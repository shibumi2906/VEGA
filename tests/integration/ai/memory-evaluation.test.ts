import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { localCertificate } from '../../../tools/testing/tls.mjs';

test('paired evaluation resumes unknown request without paid resend and blinds 24 outputs (mock HTTPS)', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'vega-evaluation-'));
  const source = { kind: 'book', id: 'revision', workId: 'work', branchId: 'branch' };
  const frozen = { headId: 'revision', hash: 'hash', fields: [{ path: '/0/text' }] };
  const lesson = {
    id: 'lesson',
    version: 1,
    status: 'active',
    payload: { kind: 'lesson', format: 'book', value: 'Передавать эмоции действиями' },
  };
  const requests = new Map<string, { id: string; memory: boolean }>();
  let unknown = true,
    proposes = 0;
  const server = createServer(localCertificate(), async (req, res) => {
    assert.equal(req.headers.cookie, '__Host-vega_session=synthetic-eval');
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.method === 'POST') assert.equal(req.headers['x-csrf-token'], 'csrf');
    const input = body ? JSON.parse(body) : {},
      path = req.url!;
    const send = (data: unknown) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (path === '/v1/identity/session') return send({ csrfToken: 'csrf' });
    if (path.endsWith('/creative'))
      return send({ enabled: true, configured: true, model: 'synthetic-test-only' });
    if (path.endsWith('/memory')) return send({ entries: [lesson] });
    if (path.endsWith('/native/source')) return send(frozen);
    if (path.endsWith('/native/propose')) {
      assert.deepEqual(input.operation.ref, source);
      assert.equal(input.operation.expectedHash, 'hash');
      if (!requests.has(input.requestKey)) {
        proposes++;
        requests.set(input.requestKey, {
          id: input.requestKey,
          memory: input.preferences.useExperience,
        });
      }
      return send(requests.get(input.requestKey));
    }
    if (path.endsWith('/native/history'))
      return send({
        proposals: [...requests.values()].map((r) => ({
          id: r.id,
          changes: [{ label: 'Текст', before: 'До', after: 'После' }],
        })),
      });
    const row = [...requests.values()].find((r) => path.endsWith('/' + r.id));
    if (row)
      return send({
        state: unknown ? 'unknown' : 'completed',
        context: { entries: row.memory ? [lesson] : [] },
        inputTokens: 100,
        outputTokens: 50,
      });
    assert.fail('Unexpected mutation: ' + path);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const config = join(folder, 'config.json'),
    results = join(folder, 'results.json'),
    session = join(folder, 'session');
  await writeFile(session, '__Host-vega_session=synthetic-eval');
  await writeFile(
    config,
    JSON.stringify({
      origin: `https://127.0.0.1:${address.port}`,
      projectId: 'project',
      source,
      paths: ['/0/text'],
      lessonId: 'lesson',
      sessionFile: session,
      caFile: resolve('var/dev/tls/localhost.crt'),
    }),
  );
  const run = () =>
    promisify(execFile)(
      process.execPath,
      [
        'node_modules/tsx/dist/cli.mjs',
        'tools/operator/creative-memory-evaluation.ts',
        config,
        results,
      ],
      { timeout: 30_000 },
    );
  try {
    await assert.rejects(run(), /EVAL_STOP_unknown/);
    assert.equal(proposes, 1);
    unknown = false;
    await run();
    assert.equal(proposes, 24);
    await run();
    assert.equal(proposes, 24, 'completed campaign never generates again');
    const campaign = JSON.parse(await readFile(results, 'utf8'));
    assert.equal(campaign.trials.length, 24);
    const blind = await readFile(join(folder, 'blind-review.json'), 'utf8');
    assert.equal(JSON.parse(blind).length, 24);
    assert.doesNotMatch(blind, /baseline|"memory"|synthetic-eval|csrf|requestKey|requestId/);
    assert.doesNotMatch(await readFile(results, 'utf8'), /synthetic-eval|"csrf"/);
  } finally {
    await new Promise<void>((done, fail) => server.close((e) => (e ? fail(e) : done())));
    await rm(folder, { recursive: true, force: true });
  }
});
