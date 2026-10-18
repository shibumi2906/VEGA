import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret(): string {
  let bits = 0,
    value = 0,
    result = '';
  for (const byte of randomBytes(20)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += alphabet[(value >>> bits) & 31];
    }
  }
  return result;
}
export function totp(secret: string, counter: number): string {
  let bits = 0,
    value = 0;
  const bytes: number[] = [];
  for (const char of secret) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) throw new Error('Invalid TOTP secret');
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 255);
    }
  }
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hash = createHmac('sha1', Buffer.from(bytes)).update(message).digest();
  const offset = hash[hash.length - 1]! & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
export function totpCounter(secret: string, code: string, now: Date, last: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now.getTime() / 30000);
  for (const counter of [current, current - 1, current + 1])
    if (counter > last && timingSafeEqual(Buffer.from(totp(secret, counter)), Buffer.from(code)))
      return counter;
  return null;
}
export class MfaCipher {
  private readonly key: Buffer;
  constructor(key: string) {
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('MFA encryption requires a 256-bit key');
    this.key = Buffer.from(key, 'hex');
  }
  seal(secret: string, userId: string): string {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from('VEGA:MFA:v1:' + userId));
    const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return [
      'v1',
      iv.toString('hex'),
      cipher.getAuthTag().toString('hex'),
      body.toString('hex'),
    ].join(':');
  }
  open(envelope: string, userId: string): string {
    const [version, iv, tag, body] = envelope.split(':');
    if (version !== 'v1' || !iv || !tag || !body) throw new Error('Invalid encrypted MFA envelope');
    const cipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'hex'));
    cipher.setAAD(Buffer.from('VEGA:MFA:v1:' + userId));
    cipher.setAuthTag(Buffer.from(tag, 'hex'));
    return Buffer.concat([cipher.update(Buffer.from(body, 'hex')), cipher.final()]).toString(
      'utf8',
    );
  }
}
