import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication } from '../../../apps/api/dist/http/application.js';
import { configureCreative } from '../../../apps/api/dist/modules/operations/creative.routes.js';
import type { CreativeStudio, IdentityService } from '../../../packages/application/dist/index.js';
import {
  CreativeSources,
  IdentityError,
  type Actor,
  type Projects,
  type DockerScanner,
} from '../../../packages/application/dist/index.js';

const actor = {} as Actor;
let allowed = true;
const projects = {
  run: async (_actor: unknown, work: (c: unknown) => Promise<unknown>) => work({}),
  loadActive: async () => {
    if (!allowed) throw new IdentityError(403, 'ACCESS_DENIED');
  },
} as unknown as Projects;
test('source extraction preserves text, encodings and checks access before parsing', async () => {
  const service = new CreativeSources(projects);
  for (const filename of ['notes.txt', 'heroes.md']) {
    const result = await service.extract(
      actor,
      'project',
      filename,
      Buffer.from('Лирия\r\nЙорст').toString('base64'),
    );
    assert.equal(result.text, 'Лирия\nЙорст');
    assert.equal(result.ocr, false);
  }
  const utf16 = await service.extract(
    actor,
    'project',
    'notes.txt',
    Buffer.from('\ufeffЛирия', 'utf16le').toString('base64'),
  );
  assert.equal(utf16.text, 'Лирия');
  const cp = await service.extract(
    actor,
    'project',
    'notes.txt',
    Buffer.from([0xcc, 0xe8, 0xf0]).toString('base64'),
    'windows-1251',
  );
  assert.equal(cp.text, 'Мир');
  for (const [name, data] of [
    ['bad.doc', 'test'],
    ['bad.pdf', 'test'],
    ['../bad.md', 'test'],
    ['bad.md', ''],
    ['bad.md', '\u0000'],
  ])
    await assert.rejects(
      service.extract(actor, 'project', name!, Buffer.from(data!).toString('base64')),
    );
  await assert.rejects(service.extract(actor, 'project', 'bad.md', 'YWJj=abc'), /SIZE_OR_ENCODING/);
  allowed = false;
  try {
    await assert.rejects(service.extract(actor, 'project', 'notes.txt', 'YWJj'), /ACCESS_DENIED/);
  } finally {
    allowed = true;
  }
});
test('document extraction passes bounded bytes to isolated runner and reports OCR without guessing', async () => {
  const calls: Record<string, unknown>[] = [];
  const runner = {
    run: async (request: Record<string, unknown>) => {
      calls.push(request);
      return {
        text: 'Распознанный герой',
        rawText: '><\nРаспознанный герой',
        normalization: {
          version: 1,
          removedLines: 1,
          joinedLines: 0,
          uncertainLines: 0,
          rawFallback: false,
        },
        ocr: true,
        warnings: ['ocr-not-exact-text-import'],
      };
    },
  } as unknown as DockerScanner;
  const service = new CreativeSources(projects, runner);
  const result = await service.extract(
    actor,
    'project',
    'source.pdf',
    Buffer.from('%PDF-synthetic').toString('base64'),
  );
  assert.equal(result.ocr, true);
  assert.equal(result.text, 'Распознанный герой');
  assert.equal(result.rawText, '><\nРаспознанный герой');
  assert.equal(result.normalization?.removedLines, 1);
  assert.equal(calls[0]!.operation, 'creative_source');
  const rejected = new CreativeSources(projects, {
    run: async () => ({ state: 'rejected', code: 'SOURCE_PAGE_LIMIT' }),
  } as unknown as DockerScanner);
  await assert.rejects(
    rejected.extract(
      actor,
      'project',
      'source.pdf',
      Buffer.from('%PDF-synthetic').toString('base64'),
    ),
    /SOURCE_PAGE_LIMIT/,
  );
});

test('source HTTP route enforces session, origin, CSRF and project write access', async () => {
  const app = await createApplication({ ready: async () => true });
  const server = app.getHttpAdapter().getInstance();
  const identity = {
    config: { publicOrigin: 'https://vega.test' },
    authenticate: async (token: string) => {
      if (token !== 'test') throw new IdentityError(401, 'SESSION_REQUIRED');
      return actor;
    },
    checkCsrf: (_token: string, csrf: string) => {
      if (csrf !== 'csrf') throw new IdentityError(403, 'CSRF_INVALID');
    },
  } as unknown as IdentityService;
  configureCreative(server, identity, {
    works: { projects },
    settle: async () => {},
  } as unknown as CreativeStudio);
  const url = '/v1/projects/00000000-0000-4000-8000-000000000001/creative/sources/extract';
  const headers = {
    cookie: '__Host-vega_session=test',
    origin: 'https://vega.test',
    'x-csrf-token': 'csrf',
  };
  const payload = {
    filename: 'heroes.md',
    base64: Buffer.from('Лирия — тигрица').toString('base64'),
  };
  try {
    assert.equal(
      (
        await server.inject({
          method: 'POST',
          url,
          headers: { origin: 'https://vega.test' },
          payload,
        })
      ).statusCode,
      401,
    );
    for (const override of [{ origin: 'https://evil.test' }, { 'x-csrf-token': 'wrong' }])
      assert.equal(
        (
          await server.inject({
            method: 'POST',
            url,
            headers: { ...headers, ...override },
            payload,
          })
        ).statusCode,
        403,
      );
    const response = await server.inject({ method: 'POST', url, headers, payload });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().text, 'Лирия — тигрица');
    allowed = false;
    assert.equal((await server.inject({ method: 'POST', url, headers, payload })).statusCode, 403);
  } finally {
    allowed = true;
    await app.close();
  }
});
