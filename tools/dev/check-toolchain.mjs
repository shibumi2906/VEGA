import { readFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const root = new URL('../../', import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const lock = await readJson('toolchain.lock.json');
if (process.versions.node !== lock.node) {
  throw new Error(`Expected Node.js ${lock.node}, received ${process.versions.node}`);
}
const workspace = await readJson('package.json');
if (workspace.packageManager !== lock.packageManager)
  throw new Error('Package manager pin mismatch');
const python = spawnSync('python', ['--version'], { encoding: 'utf8', windowsHide: true });
if (python.status !== 0 || python.stdout.trim() !== `Python ${lock.python}`) {
  throw new Error(`Expected Python ${lock.python}; check python --version`);
}
const installedPnpm = await readJson('node_modules/pnpm/package.json');
if (`pnpm@${installedPnpm.version}` !== lock.packageManager)
  throw new Error('Installed pnpm mismatch');
const manifests = ['package.json'];
for (const parent of ['apps', 'packages'])
  for (const name of await readdir(new URL(parent + '/', root)))
    manifests.push(`${parent}/${name}/package.json`);
for (const path of manifests) {
  const manifest = await readJson(path);
  for (const [name, version] of Object.entries({
    ...manifest.dependencies,
    ...manifest.devDependencies,
  })) {
    if (version.startsWith('workspace:')) continue;
    if (lock.packages[name]?.version !== version) throw new Error(`${path}: unpinned ${name}`);
  }
}
console.log(
  `Toolchain pins verified: Node ${lock.node}, ${lock.packageManager}, Python ${lock.python}`,
);
