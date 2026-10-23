import { generateKeyPairSync } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const directory = fileURLToPath(new URL('../../../var/dev/', import.meta.url));
await mkdir(directory, { recursive: true });
const keys = generateKeyPairSync('ed25519');
await writeFile(
  directory + 'package-signing.pem',
  keys.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  { flag: 'wx', mode: 0o600 },
);
await writeFile(
  directory + 'package-signing.pub',
  keys.publicKey.export({ type: 'spki', format: 'pem' }),
  { flag: 'wx', mode: 0o644 },
);
console.log('Ключ подписи создан в var/dev; закрытый ключ не выводится и не входит в Git.');
