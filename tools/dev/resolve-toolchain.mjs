// Explicit maintenance command; normal installation uses the checked-in lockfiles.
import { readFile, writeFile } from 'node:fs/promises';

const majors = {
  pnpm: 10,
  typescript: 5,
  eslint: 10,
  '@eslint/js': 10,
  'typescript-eslint': 8,
  prettier: 3,
  'eslint-config-prettier': 10,
  tsx: 4,
  react: 19,
  'react-dom': 19,
  '@types/react': 19,
  '@types/react-dom': 19,
  '@types/node': 24,
  vite: 7,
  '@vitejs/plugin-react': 5,
  '@nestjs/common': 11,
  '@nestjs/core': 11,
  '@nestjs/platform-fastify': 11,
  fastify: 5,
  'reflect-metadata': 0,
  rxjs: 7,
  pg: 8,
  '@types/pg': 8,
};

// Preserve newly introduced package families when this explicit maintenance command is used.
const previous = JSON.parse(
  await readFile(new URL('../../toolchain.lock.json', import.meta.url), 'utf8'),
);
for (const [name, entry] of Object.entries(previous.packages))
  if (majors[name] === undefined) majors[name] = Number(entry.version.split('.')[0]);
const packages = Object.fromEntries(
  await Promise.all(
    Object.entries(majors).map(async ([name, major]) => {
      const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}`, {
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`${name}: registry HTTP ${response.status}`);
      const metadata = await response.json();
      const version = Object.keys(metadata.versions)
        .filter((value) => /^\d+\.\d+\.\d+$/.test(value) && Number(value.split('.')[0]) === major)
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        .at(-1);
      if (!version) throw new Error(`${name}: no stable version for major ${major}`);
      const selected = metadata.versions[version];
      if (selected.deprecated) throw new Error(`${name}@${version}: ${selected.deprecated}`);
      return [
        name,
        {
          version,
          license: selected.license,
          engines: selected.engines ?? {},
          integrity: selected.dist.integrity,
          source: `https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`,
        },
      ];
    }),
  ),
);

const lock = {
  schema_version: 1,
  node: process.versions.node,
  python: '3.13.2',
  packageManager: `pnpm@${packages.pnpm.version}`,
  packages,
};
await writeFile(
  new URL('../../toolchain.lock.json', import.meta.url),
  `${JSON.stringify(lock, null, 2)}\n`,
);
console.log(
  JSON.stringify(
    Object.fromEntries(Object.entries(packages).map(([name, item]) => [name, item.version])),
    null,
    2,
  ),
);
