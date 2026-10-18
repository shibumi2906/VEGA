// Record only newly introduced exact dependencies; existing pins are never upgraded here.
import { readFile, readdir, writeFile } from 'node:fs/promises';
const root = new URL('../../', import.meta.url);
const lock = JSON.parse(await readFile(new URL('toolchain.lock.json', root), 'utf8'));
const paths = ['package.json'];
for (const parent of ['apps', 'packages'])
  for (const name of await readdir(new URL(parent + '/', root)))
    paths.push(`${parent}/${name}/package.json`);
for (const path of paths) {
  const manifest = JSON.parse(await readFile(new URL(path, root), 'utf8'));
  for (const [name, version] of Object.entries({
    ...manifest.dependencies,
    ...manifest.devDependencies,
  })) {
    if (version.startsWith('workspace:')) continue;
    if (!/^\d+\.\d+\.\d+$/.test(version))
      throw new Error(`Non-exact dependency ${name}: ${version}`);
    if (lock.packages[name]) {
      if (lock.packages[name].version !== version) throw new Error(`Existing pin changed: ${name}`);
      continue;
    }
    const source = `https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`;
    const response = await fetch(source, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Registry returned ${response.status} for ${name}`);
    const metadata = await response.json();
    lock.packages[name] = {
      version,
      license: metadata.license,
      engines: metadata.engines ?? {},
      integrity: metadata.dist.integrity,
      source,
    };
  }
}
await writeFile(new URL('toolchain.lock.json', root), JSON.stringify(lock, null, 2) + '\n');
console.log('Exact new dependency pins recorded; existing pins preserved');
