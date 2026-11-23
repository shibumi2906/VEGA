import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import {
  VisualGeneration,
  Comics,
  ComicGeneration,
  AiService,
  ImageEdits,
  JobRecovery,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { visualFixture } from './bible.js';
export async function verifyVisualGeneration(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await visualFixture(pool, identity, actor, storage),
    ai = new AiService(f.works),
    service = new VisualGeneration(ai, f.bibles),
    neighbor = await f.add('variant');
  await ai.configure(actor, ['image.variant-fake-1']);
  await ai.budget.configure(actor, f.project.id, '1000000', 'USD');
  f.document.boards[0]!.refs[0]!.licenseVersionId = f.license.id;
  const bible = await f.bibles.save(actor, f.project.id, {
    document: f.document,
    expectedVersion: 0,
  });
  await f.bibles.approve(actor, f.project.id, bible.id, bible.hash);
  const edits = new ImageEdits(f.rights),
    mask = await edits.save(actor, f.project.id, {
      key: randomUUID(),
      sourceVersionId: f.asset.versionId,
      spec: {
        schemaVersion: 1,
        ppi: 300,
        operations: [{ type: 'mask', x: 8, y: 8, radius: 4, value: 0 }],
      },
    });
  const quote = await ai.budget.quote(
      actor,
      f.project.id,
      'image.variant-fake-1',
      'image.variant',
      1,
    ),
    input = {
      key: randomUUID(),
      sourceVersionId: f.asset.versionId,
      bibleVersionId: bible.id,
      maskEditId: mask.id,
      quoteId: quote.id,
      seed: 42,
    };
  const job = await service.create(actor, f.project.id, input);
  assert.deepEqual(await service.create(actor, f.project.id, input), job);
  const claimed = await ai.jobs.claim(actor, randomUUID());
  assert.equal(claimed!.id, job.id);
  const output = await service.execute(actor, {
    id: job.id,
    workerId: claimed!.lease_owner!,
    token: claimed!.fencing_token,
  });
  assert.ok(output.fake);
  assert.equal(output.identity, 'unchecked');
  assert.equal(output.cost.actualMicros, '0');
  assert.equal(output.seed, 42);
  assert.ok(output.contextHash);
  assert.equal(output.model.provider, 'fake');
  await assert.rejects(
    async () =>
      service.decide(actor, job.id, {
        decision: 'accepted',
        identity: 'uncertain',
        space: 'confirmed',
        style: 'confirmed',
        notes: 'Still uncertain',
      }),
    /CONTINUITY_REVIEW_REQUIRED/,
  );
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
    await page.goto(base + '/?section=visual&project=' + f.project.id);
    const section = page.getByRole('region', { name: 'Варианты изображения' }),
      accept = section.getByRole('button', { name: 'Принять проверенный вариант', exact: true });
    await section.getByLabel('ID задания предложения', { exact: true }).fill(job.id);
    await expect(accept).toBeDisabled();
    await section.getByRole('button', { name: 'Открыть вариант', exact: true }).click();
    await expect(
      section.getByRole('img', { name: 'Предлагаемый Fake вариант', exact: true }),
    ).toBeVisible();
    await section.getByLabel('ID задания предложения', { exact: true }).fill(randomUUID());
    await expect(
      section.getByRole('img', { name: 'Предлагаемый Fake вариант', exact: true }),
    ).toHaveCount(0);
    await expect(accept).toBeDisabled();
    await section.getByLabel('ID задания предложения', { exact: true }).fill(job.id);
    await section.getByRole('button', { name: 'Открыть вариант', exact: true }).click();
    await expect(
      section.getByRole('img', { name: 'Предлагаемый Fake вариант', exact: true }),
    ).toBeVisible();
    for (const k of ['identity', 'space', 'style'])
      await section.getByLabel('Continuity ' + k, { exact: true }).selectOption('confirmed');
    await section
      .getByLabel('Комментарий review', { exact: true })
      .fill('Human synthetic fixture review');
    await accept.click();
    await expect(section.getByRole('status')).toContainText('Review: accepted');
  } finally {
    await browser.close();
  }
  assert.equal((await service.get(actor, job.id)).decision, 'accepted');
  assert.deepEqual(
    await f.assets.storage.get((await f.assets.downloadable(actor, neighbor.uploadId)).final_key!),
    neighbor.bytes,
  );
  assert.deepEqual(
    await f.assets.storage.get((await f.assets.downloadable(actor, f.asset.uploadId)).final_key!),
    f.asset.bytes,
  );
  const comics = new Comics(f.bibles),
    comicGeneration = new ComicGeneration(comics, service);
  const scope = await f.works.projects.run(actor, (c) =>
    f.works.repository.create(c, actor.organizationId, f.project.id, 'Panel sources'),
  );
  const root = randomUUID(),
    scene = randomUUID();
  const sourceRevision = await f.works.save(actor, scope, null, [
    { id: root, parentId: null, kind: 'root', position: 0, data: {} },
    { id: scene, parentId: root, kind: 'scene', position: 0, data: {}, text: 'Keeper listens' },
  ]);
  const planned = await comicGeneration.plan(
    actor,
    f.project.id,
    [
      {
        kind: 'revision',
        projectId: f.project.id,
        workId: scope.workId,
        branchId: scope.branchId,
        revisionId: sourceRevision.id,
        nodeId: scene,
      },
    ],
    'comic',
  );
  const plannedRow = await comics.get(actor, f.project.id, planned.id),
    panelId = planned.mapping[0]!.panelId;
  assert.equal(plannedRow.document.panelSources![0]!.sourceHash, sourceRevision.hash);
  plannedRow.document.imageLayers.push({
    id: randomUUID(),
    panelId,
    assetVersionId: neighbor.versionId,
    bibleVersionId: bible.id,
    opacity: 1,
  });
  const beforeAttach = await comics.save(actor, f.project.id, {
    document: plannedRow.document,
    comicId: planned.comicId,
    expectedVersion: planned.version,
  });
  const attached = await comicGeneration.attachImage(actor, f.project.id, beforeAttach.id, {
    panelId,
    jobId: job.id,
    expectedVersion: beforeAttach.version,
  });
  const attachedRow = await comics.get(actor, f.project.id, attached.id);
  assert.deepEqual(attachedRow.document.imageLayers[0], plannedRow.document.imageLayers[0]);
  assert.deepEqual(attachedRow.document.issues, plannedRow.document.issues);
  assert.deepEqual(attachedRow.document.languageLayers, plannedRow.document.languageLayers);
  assert.equal(attachedRow.document.imageLayers[1]!.assetVersionId, output.resultVersionId);
  assert.equal(attachedRow.imageLayers[1]!.approved, false);
  await assert.rejects(
    comicGeneration.attachImage(actor, f.project.id, attached.id, {
      panelId: randomUUID(),
      jobId: job.id,
      expectedVersion: attached.version,
    }),
    /PANEL_NOT_FOUND/,
  );
  const retryQuote = await ai.budget.quote(
    actor,
    f.project.id,
    'image.variant-fake-1',
    'image.variant',
    1,
  );
  const panelRetry = await comicGeneration.proposeImage(actor, f.project.id, attached.id, panelId, {
    ...input,
    key: randomUUID(),
    quoteId: retryQuote.id,
    seed: 44,
  });
  const retryClaim = await ai.jobs.claim(actor, randomUUID());
  assert.equal(retryClaim!.id, panelRetry.id);
  const retryResult = await service.execute(actor, {
    id: panelRetry.id,
    workerId: retryClaim!.lease_owner!,
    token: retryClaim!.fencing_token,
  });
  assert.ok(retryResult.fake);
  await service.decide(actor, panelRetry.id, {
    decision: 'accepted',
    identity: 'confirmed',
    space: 'confirmed',
    style: 'confirmed',
    notes: 'Manual selected-panel retry review',
  });
  const replaced = await comicGeneration.attachImage(actor, f.project.id, attached.id, {
    panelId,
    layerId: attachedRow.document.imageLayers[1]!.id,
    jobId: panelRetry.id,
    expectedVersion: attached.version,
  });
  const replacedRow = await comics.get(actor, f.project.id, replaced.id);
  assert.deepEqual(replacedRow.document.imageLayers[0], attachedRow.document.imageLayers[0]);
  assert.deepEqual(replacedRow.document.issues, attachedRow.document.issues);
  assert.deepEqual(replacedRow.document.languageLayers, attachedRow.document.languageLayers);
  assert.equal(replacedRow.document.imageLayers[1]!.id, attachedRow.document.imageLayers[1]!.id);
  assert.notEqual(retryResult.resultVersionId, output.resultVersionId);
  assert.equal(replacedRow.document.imageLayers[1]!.assetVersionId, retryResult.resultVersionId);
  const cancelQuote = await ai.budget.quote(
    actor,
    f.project.id,
    'image.variant-fake-1',
    'image.variant',
    1,
  );
  const cancelled = await service.create(actor, f.project.id, {
    ...input,
    key: randomUUID(),
    quoteId: cancelQuote.id,
    seed: 43,
  });
  await new JobRecovery(ai.jobs).cancel(actor, cancelled.id);
  assert.equal((await ai.budget.view(actor, f.project.id)).account.reserved_micros, '0');
  await f.works.projects.lifecycle(actor, f.project.id, 'archive', 1);
  await assert.rejects(
    service.create(actor, f.project.id, { ...input, key: randomUUID() }),
    /PROJECT_NOT_ACTIVE/,
  );
}
