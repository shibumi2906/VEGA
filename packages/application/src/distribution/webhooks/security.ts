import { createHmac, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
const blocked = new BlockList();
for (const [ip, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['192.88.99.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  blocked.addSubnet(ip, prefix, 'ipv4');
for (const [ip, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  blocked.addSubnet(ip, prefix, 'ipv6');
export function publicWebhookAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  // Only global unicast IPv6; mapped IPv4, NAT64, local, multicast and transition ranges denied.
  return family === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !blocked.check(address, 'ipv6');
}
export interface WebhookNetworkPolicy {
  allowedHosts: readonly string[];
  testReceiver?: string;
}
export type WebhookResolver = (hostname: string) => Promise<{ address: string; family: number }[]>;
export async function webhookTarget(
  raw: string,
  policy: WebhookNetworkPolicy,
  resolve: WebhookResolver = (host) => lookup(host, { all: true, verbatim: true }),
) {
  const url = new URL(raw);
  if (url.username || url.password || url.hash || url.search || raw.length > 2048)
    throw new Error('WEBHOOK_URL_DENIED');
  const test =
    policy.testReceiver !== undefined &&
    raw === policy.testReceiver &&
    url.protocol === 'http:' &&
    url.hostname === '127.0.0.1' &&
    !!url.port;
  if (test) return { url, address: '127.0.0.1', family: 4, test: true };
  if (
    url.protocol !== 'https:' ||
    (url.port && url.port !== '443') ||
    isIP(url.hostname.replace(/^\[|\]$/g, '')) ||
    !policy.allowedHosts.includes(url.hostname.toLowerCase())
  )
    throw new Error('WEBHOOK_URL_DENIED');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let addresses: { address: string; family: number }[];
  try {
    addresses = await Promise.race([
      resolve(url.hostname),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('WEBHOOK_DNS_TIMEOUT')), 5000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!addresses.length || addresses.some((a) => !publicWebhookAddress(a.address)))
    throw new Error('WEBHOOK_ADDRESS_DENIED');
  return { url, ...addresses[0]!, test: false };
}
export function webhookSignature(secret: string, timestamp: string, eventId: string, body: string) {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('WEBHOOK_KEY_INVALID');
  return createHmac('sha256', Buffer.from(secret, 'hex'))
    .update(timestamp + '.' + eventId + '.' + body)
    .digest('hex');
}
export function verifyWebhook(
  secret: string,
  headers: { timestamp: string; eventId: string; signature: string },
  body: string,
  now: number,
  seen: ReadonlySet<string>,
) {
  if (
    !/^\d{10}$/.test(headers.timestamp) ||
    Math.abs(now / 1000 - Number(headers.timestamp)) > 300 ||
    seen.has(headers.eventId) ||
    !/^sha256=[a-f0-9]{64}$/.test(headers.signature)
  )
    return false;
  const expected = Buffer.from(
    webhookSignature(secret, headers.timestamp, headers.eventId, body),
    'hex',
  );
  return timingSafeEqual(expected, Buffer.from(headers.signature.slice(7), 'hex'));
}
export async function sendWebhook(
  raw: string,
  policy: WebhookNetworkPolicy,
  body: string,
  headers: Record<string, string>,
) {
  // Resolve once per attempt, validate ALL answers, then pin the chosen socket address.
  const target = await webhookTarget(raw, policy);
  await new Promise<void>((resolve, reject) => {
    const send = target.test ? httpRequest : httpsRequest;
    const req = send(
      target.url,
      {
        method: 'POST',
        agent: false,
        family: target.family,
        headers: {
          ...headers,
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(body)),
        },
        lookup: (_host, _options, callback) => callback(null, target.address, target.family),
        ...(target.test ? {} : { servername: target.url.hostname, rejectUnauthorized: true }),
      },
      (response) => {
        const code = response.statusCode ?? 0;
        response.destroy(); // No response body or redirect is consumed or exposed.
        if (code >= 200 && code < 300) resolve();
        else reject(new Error('WEBHOOK_HTTP_FAILED'));
      },
    );
    const timer = setTimeout(() => req.destroy(new Error('WEBHOOK_TIMEOUT')), 5000);
    req.once('close', () => clearTimeout(timer));
    req.once('error', reject);
    req.end(body);
  });
}
