/** Paid evaluation runner. Uses an existing authenticated session and normal API guards. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { request } from 'node:https';
import { resolve, dirname } from 'node:path';
import type { MemoryEntry, CreativeContext } from '../../packages/domain/src/ai/creative-memory.js';
import type { NativeRef } from '../../packages/domain/src/ai/native.js';

const cases = [
  'Усиль напряжение перед открытием двери.',
  'Покажи недоверие героя через наблюдаемое действие.',
  'Сделай передачу ключа поворотным событием.',
  'Добавь препятствие, которое герой преодолевает без случайного спасения.',
  'Усиль конфликт между долгом и желанием героя.',
  'Сделай последнюю фразу поводом читать дальше.',
  'Убери объяснение эмоций и передай их поступками.',
  'Сделай пространственную последовательность понятнее.',
  'Добавь значимую предметную деталь.',
  'Сократи повторяющиеся объяснения, сохрани причинность.',
  'Сделай выбор героя ощутимым через последствия.',
  'Уточни мотивацию второго персонажа, сохрани интригу.',
];
interface EvalSource {
  headId: string;
  hash: string;
  fields: { path: string }[];
}
interface EvalResult extends Record<string, unknown> {
  state: string;
  context: CreativeContext | null;
}
interface EvalProposal {
  id: string;
  changes: unknown;
}
interface Config {
  origin: string;
  projectId: string;
  source: NativeRef;
  paths: string[];
  lessonId: string;
  sessionFile: string;
  caFile?: string;
}
interface Trial {
  pair: number;
  arm: 'baseline' | 'memory';
  requestKey: string;
  requestId?: string;
  started?: number;
  result?: Record<string, unknown>;
  proposal?: unknown;
  elapsedMs?: number;
}
interface Campaign {
  configHash: string;
  model: string;
  source: unknown;
  lesson: unknown;
  trials: Trial[];
}

async function main() {
  const configPath = process.argv[2],
    output = resolve(process.argv[3] ?? 'artifacts/memory-evaluation/results.json');
  if (!configPath)
    throw new Error(
      'Usage: tsx tools/operator/creative-memory-evaluation.ts CONFIG.json [RESULTS.json]',
    );
  const config = JSON.parse(await readFile(configPath, 'utf8')) as Config;
  const origin = new URL(config.origin);
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== config.origin ||
    config.source.kind !== 'book' ||
    !config.paths.length ||
    config.paths.length > 3
  )
    throw new Error('EVAL_CONFIG_INVALID');
  // The session file is never copied into results or error output.
  const cookie = (await readFile(config.sessionFile, 'utf8')).trim();
  if (!/^__Host-vega_session=[^;\s]+$/.test(cookie)) throw new Error('EVAL_SESSION_FILE_INVALID');
  const ca = config.caFile ? await readFile(config.caFile) : undefined;
  let csrf = '';
  async function api<T>(path: string, body?: unknown): Promise<T> {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((done, fail) => {
      const req = request(
        new URL(path, origin),
        {
          method: payload ? 'POST' : 'GET',
          ...(ca ? { ca } : {}),
          headers: {
            cookie,
            origin: origin.origin,
            ...(payload ? { 'content-type': 'application/json', 'x-csrf-token': csrf } : {}),
            ...(payload ? { 'content-length': Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            text += chunk;
            if (text.length > 8_000_000) req.destroy(new Error('EVAL_RESPONSE_TOO_LARGE'));
          });
          res.on('end', () => {
            if (res.statusCode !== 200) {
              fail(new Error(`EVAL_HTTP_${res.statusCode}`));
              return;
            }
            try {
              done(JSON.parse(text));
            } catch {
              fail(new Error('EVAL_RESPONSE_INVALID'));
            }
          });
        },
      );
      req.on('error', () =>
        fail(new Error('EVAL_TRANSPORT_FAILED: retained requestKey; rerun with same results file')),
      );
      req.setTimeout(60_000, () => req.destroy());
      req.end(payload);
    });
  }
  const session = await api<{ csrfToken: string }>('/v1/identity/session');
  csrf = session.csrfToken;
  if (!csrf) throw new Error('EVAL_LOGIN_REQUIRED');
  const base = `/v1/projects/${config.projectId}/creative`,
    native = base + '/native';
  const info = await api<{ enabled: boolean; configured: boolean; model: string }>(base);
  if (!info.enabled || !info.configured) throw new Error('EVAL_PROVIDER_UNAVAILABLE');
  const source = await api<EvalSource>(native + '/source', { ref: config.source });
  if (source.headId !== config.source.id) throw new Error('EVAL_FROZEN_SOURCE_NOT_HEAD');
  if (config.paths.some((path) => !source.fields.some((f: { path: string }) => f.path === path)))
    throw new Error('EVAL_SELECTION_INVALID');
  const memory = await api<{ entries: MemoryEntry[] }>(base + '/memory');
  const lessons = memory.entries.filter(
    (e) =>
      e.status === 'active' &&
      !e.stale &&
      e.payload.kind === 'lesson' &&
      (!e.payload.format || e.payload.format === 'book') &&
      !e.payload.series,
  );
  if (lessons.length !== 1 || lessons[0]?.id !== config.lessonId)
    throw new Error('EVAL_REQUIRES_ONE_CONFIRMED_BOOK_LESSON');
  const publicConfig = {
    origin: config.origin,
    projectId: config.projectId,
    source: config.source,
    paths: config.paths,
    lessonId: config.lessonId,
  };
  const configHash = createHash('sha256').update(JSON.stringify(publicConfig)).digest('hex');
  let campaign: Campaign;
  try {
    campaign = JSON.parse(await readFile(output, 'utf8')) as Campaign;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    campaign = {
      configHash,
      model: info.model,
      source,
      lesson: lessons[0],
      trials: cases.flatMap((_feedback, i) =>
        (i % 2 ? ['memory', 'baseline'] : ['baseline', 'memory']).map((arm) => ({
          pair: i + 1,
          arm: arm as Trial['arm'],
          requestKey: randomUUID(),
        })),
      ),
    };
  }
  if (
    campaign.configHash !== configHash ||
    campaign.model !== info.model ||
    JSON.stringify(campaign.source) !== JSON.stringify(source) ||
    JSON.stringify(campaign.lesson) !== JSON.stringify(lessons[0])
  )
    throw new Error('EVAL_BASELINE_CHANGED');
  await mkdir(dirname(output), { recursive: true });
  const save = () => writeFile(output, JSON.stringify(campaign, null, 2) + '\n');
  await save();
  for (const trial of campaign.trials) {
    if (trial.result) continue;
    if (!trial.requestId) {
      // Persist idempotency key before sending. Never invent a replacement key after a timeout.
      trial.started ??= Date.now();
      await save();
      const r = await api<{ id: string }>(native + '/propose', {
        requestKey: trial.requestKey,
        operation: {
          ref: config.source,
          expectedHash: source.hash,
          paths: config.paths,
          feedback: cases[trial.pair - 1],
        },
        preferences: {
          locale: 'ru',
          style: 'Лаконичная художественная проза',
          useExperience: trial.arm === 'memory',
        },
      });
      trial.requestId = r.id;
      await save();
    }
    for (let poll = 0; poll < 180; poll++) {
      const r = await api<EvalResult>(base + '/' + trial.requestId);
      if (['unknown', 'failed'].includes(r.state))
        throw new Error(`EVAL_STOP_${r.state}: inspect saved request; no automatic paid retry`);
      if (r.state === 'completed') {
        const history = await api<{ proposals: EvalProposal[] }>(native + '/history', {
          ref: config.source,
        });
        const proposal = history.proposals.find((p: { id: string }) => p.id === trial.requestId);
        if (!proposal) throw new Error('EVAL_PROPOSAL_MISSING');
        const ruleIds =
          r.context?.entries.filter((e) => e.payload.kind === 'lesson').map((e) => e.id) ?? [];
        if (
          (trial.arm === 'memory' && (ruleIds.length !== 1 || ruleIds[0] !== config.lessonId)) ||
          (trial.arm === 'baseline' && ruleIds.length)
        )
          throw new Error('EVAL_CONTEXT_MISMATCH');
        trial.result = r;
        trial.proposal = proposal;
        trial.elapsedMs = Date.now() - trial.started!;
        await save();
        break;
      }
      if (poll === 179)
        throw new Error('EVAL_WAIT_TIMEOUT: resume same results file; no new request');
      await new Promise((done) => setTimeout(done, 2000));
    }
    console.log(`Saved pair ${trial.pair}/12, ${trial.arm}; source unchanged`);
  }
  const blind = campaign.trials
    .map((t) => ({
      id: createHash('sha256').update(t.requestKey).digest('hex').slice(0, 12),
      task: cases[t.pair - 1],
      output: t.proposal,
      canonViolations: null,
      repeatedNotes: null,
      editMinutes: null,
      quality1to5: null,
      diversity1to5: null,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  // Explicitly exclude arm, request IDs, timestamps and memory from the blinded sheet.
  await writeFile(
    resolve(dirname(output), 'blind-review.json'),
    JSON.stringify(
      blind.map((row) => ({ ...row, output: (row.output as { changes: unknown }).changes })),
      null,
      2,
    ) + '\n',
  );
  console.log('24 responses saved. Human ratings remain NOT_RUN. No proposal was accepted.');
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'EVAL_FAILED');
  process.exitCode = 1;
});
