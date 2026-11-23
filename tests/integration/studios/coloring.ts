import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  Coloring,
  Assets,
  Rights,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { coloringTemplate, vectorEdit, coloringSvg } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { aiFixture } from '../ai/fixture.js';
export async function coloringFixture(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await aiFixture(pool, identity, actor);
  return { ...f, coloring: new Coloring(new Rights(new Assets(f.works.projects, storage))) };
}
export async function verifyColoring(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await coloringFixture(pool, identity, actor, storage),
    d = coloringTemplate(),
    shape = {
      id: randomUUID(),
      path: 'M 30 40 L 100 40 L 100 110 L 30 110 Z',
      stroke: '#000000',
      fill: 'none',
      strokeMm: 0.5,
      colorNumber: '1',
    };
  const next = vectorEdit(d, { type: 'put', object: shape });
  assert.equal(d.objects.length, 0);
  const first = await f.coloring.save(actor, f.project.id, { document: next, expectedVersion: 0 });
  const changed = vectorEdit(next, {
    type: 'put',
    object: { ...shape, path: 'M 30 40 L 120 40 L 120 110 L 30 110 Z' },
  });
  const second = await f.coloring.save(actor, f.project.id, {
    document: changed,
    documentId: first.documentId,
    expectedVersion: 1,
  });
  assert.equal(second.version, 2);
  assert.equal(
    (await f.coloring.get(actor, f.project.id, first.id)).document.objects[0]!.path,
    shape.path,
  );
  await assert.rejects(
    f.coloring.save(actor, f.project.id, {
      document: next,
      documentId: first.documentId,
      expectedVersion: 1,
    }),
    /VERSION_CONFLICT/,
  );
  for (const path of [
    '<script>alert(1)</script>',
    'M0 0 url(https://example.com)',
    'M 0 0 L Infinity 2',
    'M0 0 L 1e999 4',
  ])
    assert.throws(() => coloringSvg({ ...next, objects: [{ ...shape, path }] }));
  assert.equal(vectorEdit(next, { type: 'erase', id: shape.id }).objects.length, 0);
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  const svg = await f.coloring.svg(actor, f.project.id, second.id);
  assert.match(svg.svg, /width="210mm"/);
  assert.doesNotMatch(svg.svg, /<script|href="https?:/); // SVG namespace is the only standard URI.
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    await context.addCookies([
      {
        name: '__Host-vega_session',
        value: cookie.split('=')[1]!,
        url: base,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const page = await context.newPage();
    await page.goto(base + '/?project=' + f.project.id + '&section=coloring');
    const section = page.getByRole('region', { name: 'Редактор раскраски' });
    await section.getByLabel('Версия раскраски', { exact: true }).selectOption(second.id);
    await section
      .getByLabel('Object 0 path', { exact: true })
      .fill('M 40 40 L 130 40 L 130 130 L 40 130 Z');
    await section.getByRole('button', { name: 'Сохранить раскраску', exact: true }).click();
    await expect(section.getByRole('status')).toContainText('v3');
    await expect(section.getByLabel('Object 0 path', { exact: true })).toHaveValue(
      'M 40 40 L 130 40 L 130 130 L 40 130 Z',
    );
    await mkdir('artifacts/stage104', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage104/editor.png' });
    await writeFile('artifacts/stage104/coloring.svg', svg.svg);
  } finally {
    await browser.close();
  }
  await f.works.projects.lifecycle(actor, f.project.id, 'archive', 1);
  await assert.rejects(
    f.coloring.save(actor, f.project.id, { document: next, expectedVersion: 0 }),
    /PROJECT_NOT_ACTIVE/,
  );
}
