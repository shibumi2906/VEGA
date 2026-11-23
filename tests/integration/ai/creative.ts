import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  AiCredentials,
  CreativeStudio,
  CreativeProviderError,
  type CreativeProvider,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { CreativeInput } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { aiFixture } from './fixture.js';

export async function verifyCreativeStudio(pool: Pool, identity: IdentityService, actor: Actor) {
  const { works, project } = await aiFixture(pool, identity, actor);
  const credentials = new AiCredentials(works.projects, randomBytes(32).toString('hex'));
  await credentials.save(
    actor,
    'sk-proj-' + 'synthetic-creative-only'.repeat(3),
    (await credentials.status(actor)).version,
  );
  let calls = 0;
  let mode = 'success';
  const provider: CreativeProvider = {
    async count() {
      return 100;
    },
    async generate(input) {
      calls++;
      if (mode === 'unknown') throw new CreativeProviderError('OPENAI_CONNECTION_FAILED', true);
      if (mode === 'denied') throw new CreativeProviderError('OPENAI_KEY_REJECTED');
      return {
        responseId: 'synthetic-' + randomUUID(),
        model: 'gpt-6.1-sol',
        inputTokens: 100,
        outputTokens: 300,
        complete: mode !== 'incomplete',
        output:
          mode === 'invalid'
            ? {}
            : {
                artifacts: input.formats.map((format) => ({
                  format,
                  title: 'Материал ' + format,
                  summary: 'Сводка',
                  sections: [
                    { heading: 'Начало', body: 'Готовое содержание для проверки сохранения.' },
                  ],
                  assumptions: ['Выбрана широкая аудитория'],
                  factChecks: [
                    {
                      claim: '43% сайтов',
                      note: 'Не проверено; доля рынка не означает наличие уязвимости.',
                    },
                  ],
                })),
              },
      };
    },
  };
  const studio = new CreativeStudio(works, credentials, () => provider);
  const initialQuota = (await studio.info(actor, project.id)).quota;
  const input = {
    topic: 'WordPress: безопасность сайтов',
    formats: ['short_video', 'comic'],
    formatRequirements: { comic: '4 страницы по 4 панели' },
    formatPreferences: {
      short_video: { durationSeconds: 60, audience: 'Зрители Shorts' },
      comic: { audience: 'Читатели комикса', style: 'Графическая история' },
    },
  } as Partial<CreativeInput>;
  const key = randomUUID();
  const [a, b] = await Promise.all([
    studio.start(actor, project.id, key, input),
    studio.start(actor, project.id, key, input),
  ]);
  assert.equal(a.id, b.id);
  await assert.rejects(
    studio.start(actor, project.id, key, { ...input, topic: 'Другая тема' }),
    /KEY_REUSED/,
  );
  await Promise.all([
    studio.execute(actor, project.id, a.id),
    studio.execute(actor, project.id, a.id),
  ]);
  assert.equal(calls, 1);
  const completed = await studio.get(actor, project.id, a.id);
  assert.equal(completed.state, 'completed');
  assert.equal(completed.input.formatPreferences?.short_video?.durationSeconds, 60);
  assert.equal(completed.input.formatPreferences?.comic?.audience, 'Читатели комикса');
  assert.equal(completed.input.formatRequirements?.comic, '4 страницы по 4 панели');
  assert.equal(completed.artifacts.length, 2);
  assert.equal(completed.inputTokens + completed.outputTokens, 400);
  const artifact = completed.artifacts[0]!;
  assert.match(artifact.text, /Требует проверки/);
  await studio.save(
    actor,
    project.id,
    a.id,
    artifact.workId,
    artifact.revisionId,
    artifact.text + '\n\nПравка редактора.',
  );
  await assert.rejects(
    studio.save(actor, project.id, a.id, artifact.workId, artifact.revisionId, 'Устаревший текст'),
    /REVISION_CONFLICT/,
  );
  assert.match((await studio.get(actor, project.id, a.id)).artifacts[0]!.text, /Правка редактора/);
  const outside = await works.projects.run({ ...actor, organizationId: randomUUID() }, (c) =>
    c.query('SELECT id FROM creative_requests'),
  );
  assert.equal(outside.rowCount, 0);
  for (const nextMode of ['invalid', 'incomplete', 'denied', 'unknown']) {
    mode = nextMode;
    const request = await studio.start(actor, project.id, randomUUID(), input);
    await studio.execute(actor, project.id, request.id);
    const result = await studio.get(actor, project.id, request.id);
    assert.equal(result.state, nextMode === 'unknown' ? 'unknown' : 'failed');
    const row = await works.projects.run(actor, (c) =>
      c.query(
        'SELECT reserved_tokens,input_tokens,output_tokens FROM creative_requests WHERE id=$1',
        [request.id],
      ),
    );
    assert.equal(row.rows[0].reserved_tokens > 0, nextMode === 'unknown');
    if (['invalid', 'incomplete'].includes(nextMode))
      assert.equal(row.rows[0].input_tokens + row.rows[0].output_tokens, 400);
    const before: number = calls;
    await studio.execute(actor, project.id, request.id);
    assert.equal(calls, before);
  }
  mode = 'success';
  const interruptedCount = await studio.start(actor, project.id, randomUUID(), input);
  await works.projects.run(actor, (c) =>
    c.query(
      "UPDATE creative_requests SET state='counting',updated_at=clock_timestamp()-interval '4 minutes' WHERE id=$1",
      [interruptedCount.id],
    ),
  );
  await studio.resume(actor, project.id, interruptedCount.id);
  await studio.settle();
  assert.equal((await studio.get(actor, project.id, interruptedCount.id)).state, 'completed');
  const interruptedSend = await studio.start(actor, project.id, randomUUID(), input);
  await works.projects.run(actor, (c) =>
    c.query(
      "UPDATE creative_requests SET state='sending',updated_at=clock_timestamp()-interval '4 minutes' WHERE id=$1",
      [interruptedSend.id],
    ),
  );
  const callsBeforeResume = calls;
  await studio.resume(actor, project.id, interruptedSend.id);
  await studio.settle();
  assert.equal((await studio.get(actor, project.id, interruptedSend.id)).state, 'sending');
  assert.equal(calls, callsBeforeResume);
  await works.projects.run(actor, (c) =>
    c.query(
      "UPDATE creative_requests SET updated_at=clock_timestamp()-interval '12 minutes' WHERE id=$1",
      [interruptedSend.id],
    ),
  );
  await studio.resume(actor, project.id, interruptedSend.id);
  await studio.settle();
  assert.equal((await studio.get(actor, project.id, interruptedSend.id)).state, 'unknown');
  assert.equal(calls, callsBeforeResume);
  const before = await studio.info(actor, project.id);
  assert.equal(before.quota.used, initialQuota.used + 1600);
  assert.ok(before.quota.reserved > 0);
  // An old day's known usage does not consume today's allowance; unknown reservations remain held.
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO creative_requests(id,organization_id,project_id,created_by,request_key,input_hash,input,state,usage_day,reserved_tokens,input_tokens,output_tokens,model,max_output_tokens) VALUES($1,$2,$3,$4,$5,'synthetic','{}','failed',(clock_timestamp() AT TIME ZONE 'UTC')::date-1,0,200000,0,'gpt-6.1-sol',5000)",
      [randomUUID(), actor.organizationId, project.id, actor.userId, randomUUID()],
    ),
  );
  assert.deepEqual((await studio.info(actor, project.id)).quota, before.quota);
  const attempted = await Promise.allSettled(
    Array.from({ length: 12 }, () => studio.start(actor, project.id, randomUUID(), input)),
  );
  assert.ok(attempted.some((result) => result.status === 'rejected'));
  const quota = (await studio.info(actor, project.id)).quota;
  assert.ok(quota.used + quota.reserved <= 200000);
}
