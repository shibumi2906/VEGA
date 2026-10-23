import { createPublicKey, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
if (process.argv.length !== 3)
  throw new Error('Укажите путь к открытому ключу доверенного отправителя');
const key = createPublicKey(await readFile(process.argv[2]));
if (key.asymmetricKeyType !== 'ed25519') throw new Error('Требуется открытый ключ Ed25519');
const directory = fileURLToPath(new URL('../../../var/dev/', import.meta.url)),
  path = directory + 'package-trusted-signers.json',
  pem = key.export({ type: 'spki', format: 'pem' }).toString();
await mkdir(directory, { recursive: true });
let list = [];
try {
  list = JSON.parse(await readFile(path, 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
if (!Array.isArray(list) || list.some((v) => typeof v !== 'string'))
  throw new Error('Повреждён реестр доверенных ключей');
if (!list.includes(pem)) {
  list.push(pem);
  await writeFile(path, JSON.stringify(list, null, 2) + '\n', { mode: 0o600 });
}
console.log(
  'Доверенный открытый ключ: ' +
    createHash('sha256')
      .update(key.export({ type: 'spki', format: 'der' }))
      .digest('hex'),
);
