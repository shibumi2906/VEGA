import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import {
  narrativeTemplate,
  narrativePackage,
  verifyNarrativePackage,
  contentHash,
  canonicalJson,
  type NarrativePackage,
} from '../../../packages/domain/dist/index.js';
test('121: portable package consumer golden path corruption schema and semantics', async () => {
  const graph = narrativeTemplate(randomUUID),
    hash = contentHash(canonicalJson(graph)),
    expectations = [
      {
        label: 'Entry to ending',
        edges: [graph.edges[0]!.id],
        ending: graph.nodes[1]!.id,
        state: { visited: true },
      },
    ],
    p = narrativePackage(graph, randomUUID(), hash, expectations);
  assert.equal(verifyNarrativePackage(p).paths[0]!.state.visited, true);
  await mkdir('artifacts/stage121', { recursive: true });
  await writeFile('artifacts/stage121/portable.json', JSON.stringify(p, null, 2));
  const cli = spawnSync(
    process.execPath,
    [
      'node_modules/tsx/dist/cli.mjs',
      'tools/acceptance/narrative-consumer.ts',
      'artifacts/stage121/portable.json',
    ],
    { windowsHide: true, encoding: 'utf8' },
  );
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).valid, true);
  await writeFile('artifacts/stage121/consumer.json', cli.stdout);
  function corrupted(change: (p: NarrativePackage) => void, error: RegExp, rehash = false) {
    const bad = structuredClone(p);
    change(bad);
    if (rehash) {
      bad.manifest.documentHash = contentHash(canonicalJson(bad.document));
      bad.manifest.sourceHash = bad.manifest.documentHash;
      bad.manifest.expectationsHash = contentHash(canonicalJson(bad.expectations));
    }
    assert.throws(() => verifyNarrativePackage(bad), error);
    return bad;
  }
  corrupted((v) => {
    v.document.variables.visited = { type: 'boolean', initial: 'false' } as unknown as NonNullable<
      typeof graph.variables.visited
    >;
  }, /HASH/);
  corrupted(
    (v) => {
      v.document.variables.visited = {
        type: 'boolean',
        initial: 'false',
      } as unknown as NonNullable<typeof graph.variables.visited>;
    },
    /SEMANTICS/,
    true,
  );
  const bad = corrupted(
    (v) => {
      v.document.edges[0]!.to = randomUUID();
    },
    /SEMANTICS/,
    true,
  );
  await writeFile('artifacts/stage121/corrupted.json', JSON.stringify(bad));
  const failed = spawnSync(
    process.execPath,
    [
      'node_modules/tsx/dist/cli.mjs',
      'tools/acceptance/narrative-consumer.ts',
      'artifacts/stage121/corrupted.json',
    ],
    { windowsHide: true, encoding: 'utf8' },
  );
  assert.equal(failed.status, 1);
  corrupted(
    (v) => {
      v.expectations[0]!.state.visited = false;
    },
    /EXPECTATION_STATE/,
    true,
  );
  corrupted((v) => {
    v.schemaVersion = 2 as 1;
  }, /VERSION/);
});
