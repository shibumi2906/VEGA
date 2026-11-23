import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  AiService,
  AiCredentials,
  ComicGeneration,
  Comics,
  CreativeStudio,
  GeminiRequestError,
  VisualGeneration,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { visualFixture } from '../visual/bible.js';

export async function verifyGeminiQueue(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await visualFixture(pool, identity, actor, storage);
  const project = f.project.id;
  const ai = new AiService(f.works);
  f.document.boards[0]!.refs[0]!.licenseVersionId = f.license.id;
  const bible = await f.bibles.save(actor, project, { document: f.document, expectedVersion: 0 });
  await f.bibles.approve(actor, project, bible.id, bible.hash);
  await ai.budget.configure(actor, project, '510000', 'USD');
  let count = 0;
  const service = new VisualGeneration(
    ai,
    f.bibles,
    {
      generate: async (request) => {
        count++;
        assert.equal(request.mode, 'edit');
        assert.deepEqual(request.references, [f.asset.bytes]);
        if (count === 2) throw new GeminiRequestError('GEMINI_OUTCOME_UNKNOWN', 'unknown');
        return {
          bytes: f.asset.bytes,
          usage: { input: 1000, image: 1120, text: 0, thinking: 0 },
          estimatedMicros: 35100,
          responseId: 'synthetic-response',
          modelVersion: 'gemini-3.1-flash-image',
        };
      },
    },
    project,
  );
  const input = async () => ({
    key: randomUUID(),
    sourceVersionId: f.asset.versionId,
    bibleVersionId: bible.id,
    maskEditId: null,
    seed: 0,
    quoteId: (await ai.budget.quote(actor, project, 'image.variant-gemini-1', 'image.variant', 1))
      .id,
    gemini: {
      mode: 'edit' as const,
      prompt: 'Change only the jacket.',
      size: '1K' as const,
      referenceIds: [],
    },
  });
  const first = await input();
  await assert.rejects(
    new VisualGeneration(ai, f.bibles, undefined, randomUUID()).create(actor, project, first),
    /GEMINI_PROJECT_NOT_APPROVED/,
  );
  await assert.rejects(
    service.create(actor, project, {
      ...first,
      gemini: { ...first.gemini, referenceIds: [randomUUID()] },
    }),
    /APPROVED_REF_REQUIRED/,
  );
  assert.equal(count, 0);
  const queued = await service.create(actor, project, first);
  assert.deepEqual(await service.create(actor, project, first), queued);
  const run = async (id: string) => {
    const job = await ai.jobs.claim(actor, randomUUID(), 60000);
    assert.equal(job?.id, id);
    return service.execute(actor, { id, workerId: job!.lease_owner!, token: job!.fencing_token });
  };
  await run(queued.id);
  const done = await service.get(actor, queued.id);
  assert.equal(done.job.state, 'completed', JSON.stringify(done.job.result));
  assert.ok(done.result_version_id && done.result_version_id !== f.asset.versionId);
  assert.equal(done.sourceUploadId, f.asset.uploadId);
  assert.match(JSON.stringify(done.job.result), /35100/);
  await service.decide(actor, queued.id, {
    decision: 'accepted',
    identity: 'confirmed',
    space: 'confirmed',
    style: 'confirmed',
    notes: 'Synthetic review',
  });
  const secondInput = await input();
  const second = await service.create(actor, project, secondInput);
  await run(second.id);
  const unknown = await service.get(actor, second.id);
  assert.equal(unknown.job.state, 'reconciliation_required');
  assert.equal(await ai.jobs.claim(actor, randomUUID()), null);
  assert.deepEqual(await service.create(actor, project, secondInput), second);
  const blocked = await input();
  await assert.rejects(service.create(actor, project, blocked), /AI_BUDGET_LIMIT/);
  assert.equal(count, 2);
  const charges = await f.works.projects.run(
    actor,
    async (c) =>
      (
        await c.query(
          'SELECT state,actual_micros FROM ai_reservations WHERE id=ANY($1::uuid[]) ORDER BY state',
          [[done.reservation_id, unknown.reservation_id]],
        )
      ).rows,
  );
  assert.deepEqual(charges, [
    { state: 'settled', actual_micros: '35100' },
    { state: 'unknown', actual_micros: null },
  ]);

  const credentials = new AiCredentials(f.works.projects, 'ab'.repeat(32));
  await credentials.save(actor, 'sk-synthetic-credential-for-comics', 0);
  const studio = new CreativeStudio(f.works, credentials, () => ({
    count: async () => 120,
    generate: async () => ({
      responseId: 'comic-test',
      model: 'gpt-6.1-sol',
      inputTokens: 120,
      outputTokens: 100,
      complete: true,
      output: {
        artifacts: [
          {
            format: 'comic',
            title: 'Fox',
            summary: 'A fox walks through a forest.',
            sections: [{ heading: 'Page 1 · Panel 1', body: 'Draw a red fox beside a pine tree.' }],
            assumptions: [],
            factChecks: [],
          },
        ],
      },
    }),
  }));
  const started = await studio.start(actor, project, randomUUID(), {
    topic: 'Fox in the forest',
    formats: ['comic'],
  });
  await studio.execute(actor, project, started.id);
  const script = (await studio.get(actor, project, started.id)).artifacts[0]!;
  assert.equal(script.format, 'comic');
  const visual = new VisualGeneration(
    ai,
    f.bibles,
    {
      generate: async (request) => {
        assert.deepEqual(request.references, []);
        assert.match(request.prompt, /red fox beside a pine tree/);
        return {
          bytes: f.asset.bytes,
          usage: { input: 120, image: 1120, text: 0, thinking: 0 },
          estimatedMicros: 67260,
          responseId: 'comic-panel-test',
          modelVersion: 'gemini-3.1-flash-image',
        };
      },
    },
    project,
  );
  const comics = new ComicGeneration(new Comics(f.bibles), visual);
  await ai.budget.configure(actor, project, '900000', 'USD');
  const before = await comics.illustrations(actor, project, script.workId, script.revisionId);
  assert.equal(before.panels.length, 1);
  assert.deepEqual(before.jobs, []);
  const [panel, duplicate] = await Promise.all([
    comics.illustrate(actor, project, script.workId, script.revisionId, 0),
    comics.illustrate(actor, project, script.workId, script.revisionId, 0),
  ]);
  assert.equal(panel.id, duplicate.id);
  const lease = await ai.jobs.claim(actor, randomUUID(), 60000, panel.id);
  assert.ok(lease?.lease_owner);
  await visual.execute(actor, {
    id: panel.id,
    workerId: lease.lease_owner,
    token: lease.fencing_token,
  });
  const after = await comics.illustrations(actor, project, script.workId, script.revisionId);
  assert.equal(after.jobs[0]?.state, 'completed', JSON.stringify(after.jobs));
  assert.ok(after.jobs[0]?.uploadId);
}
