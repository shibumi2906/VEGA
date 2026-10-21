import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Imports,
  Works,
  importHash,
  type ImportResult,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { jobFixture } from '../../recovery/jobs/leases.js';
export async function verifyImports(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await jobFixture(pool, identity, actor),
    works = new Works(pool, identity),
    id = randomUUID();
  const text = 'AMBIGUOUS\nA line of dialogue.';
  const parsed: ImportResult = {
    parserVersion: 'contract-fixture-1',
    sourceText: text,
    extractedTextHash: importHash(text),
    blocks: [
      {
        id,
        parentId: null,
        type: 'action',
        text,
        source: { start: 0, end: text.length, page: 1, bbox: [0, 0, 100, 20] },
        confidence: 0.5,
        extensions: {},
      },
    ],
    issues: [{ id: 'ambiguous-1', blockId: id, code: 'AMBIGUOUS_TYPE', required: true }],
    unsupported: ['fixture-extension'],
  };
  const imports = new Imports(works, {
    async parse(_format, bytes) {
      assert.equal(bytes.toString(), text);
      return structuredClone(parsed);
    },
  });
  const input = {
    requestKey: randomUUID(),
    title: 'Reviewed import',
    format: 'txt',
    encoding: 'utf-8',
    bytes: Buffer.from(text).toString('base64'),
  };
  const job = await imports.dryRun(actor, f.projectId, input);
  assert.equal(job.original_hash, importHash(text));
  assert.equal((await imports.dryRun(actor, f.projectId, input)).id, job.id);
  await assert.rejects(
    imports.dryRun(actor, f.projectId, { ...input, title: 'Other' }),
    /IMPORT_KEY_REUSED/,
  );
  await assert.rejects(
    imports.commit(actor, f.projectId, job.id, { expectedVersion: 1, confirm: true }),
    /IMPORT_REVIEW_REQUIRED/,
  );
  const corrections = {
    blocks: [{ id, type: 'dialogue', text: 'Исправленная реплика', entityId: null }],
    order: [id],
    reviewedIssues: [],
    unsupportedConfirmed: false,
  };
  await imports.correct(actor, f.projectId, job.id, { expectedVersion: 1, corrections });
  await assert.rejects(
    imports.commit(actor, f.projectId, job.id, { expectedVersion: 2, confirm: true }),
    /IMPORT_REVIEW_REQUIRED/,
  );
  await imports.correct(actor, f.projectId, job.id, {
    expectedVersion: 2,
    corrections: { ...corrections, reviewedIssues: ['ambiguous-1'], unsupportedConfirmed: true },
  });
  const result = await imports.commit(actor, f.projectId, job.id, {
    expectedVersion: 3,
    confirm: true,
  });
  assert.deepEqual(
    await imports.commit(actor, f.projectId, job.id, { expectedVersion: 3, confirm: true }),
    result,
  );
  const revision = await works.revision(
    actor,
    {
      organizationId: actor.organizationId,
      projectId: f.projectId,
      workId: result.workId!,
      branchId: result.branchId!,
    },
    result.revisionId!,
  );
  assert.equal(revision.nodes.find((n) => n.id === id)!.text, 'Исправленная реплика');
  assert.equal(revision.nodes.find((n) => n.id === id)!.data.type, 'dialogue');
  assert.deepEqual(revision.nodes.find((n) => n.id === id)!.data.source, parsed.blocks[0]!.source);
  await assert.rejects(imports.get(actor, randomUUID(), job.id));
  await assert.rejects(
    imports.correct(actor, f.projectId, job.id, { expectedVersion: 3, corrections }),
    /IMPORT_TERMINAL/,
  );
  const cancelled = await imports.dryRun(actor, f.projectId, {
    ...input,
    requestKey: randomUUID(),
  });
  await imports.cancel(actor, f.projectId, cancelled.id, 1);
  await assert.rejects(
    imports.commit(actor, f.projectId, cancelled.id, { expectedVersion: 2, confirm: true }),
    /IMPORT_TERMINAL/,
  );
  await works.projects.run(actor, async (c) => {
    assert.equal(
      (
        await c.query("SELECT encode(original,'base64') AS bytes FROM import_jobs WHERE id=$1", [
          job.id,
        ])
      ).rows[0].bytes.replaceAll('\n', ''),
      input.bytes,
    );
  });
}
