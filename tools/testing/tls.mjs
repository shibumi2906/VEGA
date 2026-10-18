import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { X509Certificate } from 'node:crypto';
export function localCertificate() {
  const folder = resolve('var/dev/tls');
  mkdirSync(folder, { recursive: true });
  const key = resolve(folder, 'localhost.key'),
    cert = resolve(folder, 'localhost.crt');
  if (!existsSync(key) || !existsSync(cert)) {
    const openssl =
      process.env.VEGA_OPENSSL ??
      (process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl');
    execFileSync(
      openssl,
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '30',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost,IP:127.0.0.1',
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'ignore', windowsHide: true },
    );
  }
  const certificate = new X509Certificate(readFileSync(cert));
  if (!certificate.checkIP('127.0.0.1') || Date.parse(certificate.validTo) <= Date.now())
    throw new Error('Local TLS certificate expired or invalid; regenerate files in var/dev/tls');
  return { key: readFileSync(key), cert: readFileSync(cert) };
}
