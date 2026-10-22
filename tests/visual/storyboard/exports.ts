import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  StoryboardExports,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { ChromeStudioRenderer } from '../../../apps/worker/src/adapters/studio-export.js';
import { storyboardFixture } from '../../integration/storyboard/model.js';
import { originalImage } from '../../integration/studios/original-image.js';
import { chromium, expect } from '@playwright/test';
export async function verifyStoryboardExports(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await storyboardFixture(pool, identity, actor, storage);
  const image = await originalImage(f.service.rights, actor, f.project.id);
  f.d.panels[0]!.imageVersionId = image.versionId;
  f.d.panels.push({
    ...structuredClone(f.d.panels[0]!),
    id: randomUUID(),
    durationMs: 2000,
    imageVersionId: null,
    description: 'Explicit placeholder',
  });
  const row = await f.service.save(actor, f.project.id, { document: f.d, expectedVersion: 0 }),
    exports = new StoryboardExports(f.service, new ChromeStudioRenderer());
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  await mkdir('artifacts/stage113', { recursive: true });
  for (const format of ['json', 'csv', 'pdf', 'editable']) {
    const job = await exports.create(actor, f.project.id, row.id, format),
      claim = await exports.artifacts.jobs.claim(actor, randomUUID());
    assert.equal(claim!.id, job.id);
    await exports.artifacts.execute(actor, {
      id: job.id,
      workerId: claim!.lease_owner!,
      token: claim!.fencing_token,
    });
    const out = await exports.artifacts.get(actor, job.id),
      bytes = Buffer.from(out.bytes!, 'base64');
    assert.equal((out.toolchain.manifest as { rows: { endMs: number }[] }).rows[0]!.endMs, 1000);
    if (format === 'json') {
      const p = JSON.parse(bytes.toString());
      assert.equal(p.manifest.rows[0].placeholder, false);
      assert.equal(p.manifest.rows[1].placeholder, true);
      assert.equal(p.manifest.resources[0].licenseVersionId, image.licenseVersionId);
      assert.equal(p.manifest.rows[1].endMs, 3000);
    }
    if (format === 'csv') assert.match(bytes.toString(), /"1","0","1000","1000"/);
    await writeFile('artifacts/stage113/board.' + (format === 'editable' ? 'zip' : format), bytes);
  }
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
    await page.goto(base + '/?project=' + f.project.id);
    const section = page.getByRole('region', { name: 'Раскадровка', exact: true });
    await section.getByLabel('Storyboard revision', { exact: true }).selectOption(row.id);
    await section
      .getByRole('button', { name: 'Показать референс Storyboard panel 1', exact: true })
      .click();
    await expect(
      section.getByRole('img', { name: 'Storyboard panel 1', exact: true }),
    ).toBeVisible();
    await section
      .getByRole('article', { name: 'Panel 1', exact: true })
      .screenshot({ path: 'artifacts/stage113/panel.png' });
  } finally {
    await browser.close();
  }
}
