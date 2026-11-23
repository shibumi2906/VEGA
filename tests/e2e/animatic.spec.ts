import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  MediaTimelines,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import type { MediaTimeline } from '../../packages/domain/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import type { S3Storage } from '../../packages/platform/src/index.js';
import { mediaFixture } from '../integration/media/sources.js';
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
export async function verifyAnimatic(
  pool: Pool,
  owner: Pool,
  identity: IdentityService,
  actor: Actor,
  other: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await mediaFixture(pool, identity, actor, storage),
    video = await f.add('video'),
    service = new MediaTimelines(f.sources);
  const d: MediaTimeline = {
    schemaVersion: 1,
    title: 'Original animatic',
    storyboardRevisionId: null,
    fps: { numerator: 24, denominator: 1 },
    durationFrames: 24,
    notes: 'Original master preserved',
    markers: [{ id: randomUUID(), frame: 12, text: 'Middle' }],
    tracks: [
      {
        id: randomUUID(),
        kind: 'shots',
        muted: false,
        volume: 1,
        clips: [
          {
            id: randomUUID(),
            sourceId: video.imported!.id,
            imageVersionId: null,
            shotPanelId: null,
            startFrame: 0,
            trimFrame: 12,
            durationFrames: 24,
            caption: 'Original caption',
            notes: '',
          },
        ],
      },
    ],
  };
  const first = await service.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) SELECT gen_random_uuid(),$1,'user',$2,action,'allow',$3,$4 FROM unnest(ARRAY['works.read','works.write']) action",
      [actor.organizationId, other.userId, f.project.id, actor.userId],
    ),
  );
  const lock = await service.lock(actor, f.project.id, first.id, { action: 'acquire' });
  await assert.rejects(
    service.lock(other, f.project.id, first.id, { action: 'acquire' }),
    /LOCK_HELD/,
  );
  await assert.rejects(
    service.save(other, f.project.id, {
      document: d,
      documentId: first.documentId,
      expectedVersion: 1,
    }),
    /LOCK_REQUIRED/,
  );
  const changed = structuredClone(d);
  changed.tracks[0]!.muted = true;
  changed.tracks[0]!.volume = 0.5;
  changed.tracks[0]!.clips[0]!.trimFrame = 0;
  const second = await service.save(actor, f.project.id, {
    document: changed,
    documentId: first.documentId,
    expectedVersion: 1,
    lockToken: lock.token,
  });
  assert.deepEqual((await service.get(actor, f.project.id, second.id)).document, changed);
  assert.deepEqual((await service.get(actor, f.project.id, first.id)).document, d);
  await service.lock(actor, f.project.id, second.id, { action: 'release', token: lock.token });
  const otherLock = await service.lock(other, f.project.id, second.id, { action: 'acquire' });
  await assert.rejects(
    service.lock(other, f.project.id, second.id, { action: 'override' }),
    /ADMIN|MFA/,
  );
  const override = await service.lock(actor, f.project.id, second.id, { action: 'override' });
  assert.notEqual(override.token, otherLock.token);
  await owner.query(
    "UPDATE media_locks SET expires_at=clock_timestamp()-interval '1 second' WHERE document_id=$1",
    [first.documentId],
  );
  await assert.rejects(
    service.lock(actor, f.project.id, second.id, { action: 'renew', token: override.token }),
    /LOCK_EXPIRED/,
  );
  const taken = await service.lock(other, f.project.id, second.id, { action: 'acquire' });
  assert.notEqual(taken.token, override.token);
  await assert.rejects(
    service.save(other, f.project.id, {
      document: d,
      documentId: first.documentId,
      expectedVersion: 1,
      lockToken: taken.token,
    }),
    /VERSION_CONFLICT/,
  );
  await service.lock(other, f.project.id, second.id, { action: 'release', token: taken.token });
  assert.equal(
    (await f.sources.get(actor, f.project.id, video.imported!.id)).original_hash,
    video.row!.original_hash,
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
    await page.goto(base + '/?project=' + f.project.id + '&section=media');
    const section = page.getByRole('region', { name: 'Медиатаймлайн', exact: true });
    await section.getByLabel('Версия монтажной шкалы', { exact: true }).selectOption(second.id);
    await section.getByRole('button', { name: 'Получить блокировку', exact: true }).click();
    await expect(section.getByRole('status').last()).toHaveText('Блокировка получена');
    await section
      .getByLabel('Заметки автора', { exact: true })
      .fill('Keyboard accessible original author notes');
    await section.getByRole('button', { name: 'Сохранить аниматик', exact: true }).click();
    await expect(section.getByRole('status').last()).toHaveText('Монтажная шкала сохранена');
    await page.reload();
    await section
      .getByLabel('Версия монтажной шкалы', { exact: true })
      .selectOption({ label: 'Original animatic v3' });
    await expect(section.getByLabel('Заметки автора', { exact: true })).toHaveValue(
      'Keyboard accessible original author notes',
    );
    await mkdir('artifacts/stage115', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage115/editor.png' });
  } finally {
    await browser.close();
  }
}
