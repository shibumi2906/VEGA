import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import {
  MediaTimelines,
  MediaExports,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { MediaTimeline } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { ChromeStudioRenderer } from '../../../apps/worker/src/adapters/studio-export.js';
import { mediaFixture } from '../../integration/media/sources.js';
export async function verifyMediaExports(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await mediaFixture(pool, identity, actor, storage),
    video = await f.add('video'),
    audio = await f.add('audio'),
    timelines = new MediaTimelines(f.sources),
    exports = new MediaExports(timelines, new ChromeStudioRenderer());
  const clip = {
    id: randomUUID(),
    sourceId: video.imported!.id,
    imageVersionId: null,
    shotPanelId: null,
    startFrame: 0,
    trimFrame: 0,
    durationFrames: 48,
    caption: 'Original scene',
    notes: '',
  };
  const d: MediaTimeline = {
    schemaVersion: 1,
    title: 'Own short animatic',
    storyboardRevisionId: null,
    fps: { numerator: 24, denominator: 1 },
    durationFrames: 48,
    notes: 'Original blue shot and own synthetic tone',
    markers: [],
    tracks: [
      { id: randomUUID(), kind: 'shots', muted: false, volume: 1, clips: [clip] },
      {
        id: randomUUID(),
        kind: 'dialogue',
        muted: false,
        volume: 0.5,
        clips: [
          {
            ...clip,
            id: randomUUID(),
            sourceId: audio.imported!.id,
            startFrame: 12,
            durationFrames: 24,
            caption: 'Own tone from 0.5 to 1.5 seconds',
          },
        ],
      },
    ],
  };
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  const gap = structuredClone(d);
  gap.tracks[0]!.clips[0]!.startFrame = 1;
  gap.tracks[0]!.clips[0]!.durationFrames = 47;
  const invalid = await timelines.save(actor, f.project.id, { document: gap, expectedVersion: 0 });
  await assert.rejects(exports.create(actor, f.project.id, invalid.id, 'mp4'), /PREFLIGHT_BLOCKED/);
  const row = await timelines.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  await mkdir('artifacts/stage116', { recursive: true });
  let mp4: Buffer = Buffer.alloc(0);
  for (const format of ['mp4', 'vtt', 'srt', 'json']) {
    const job = await exports.create(actor, f.project.id, row.id, format),
      claim = await exports.artifacts.jobs.claim(actor, randomUUID());
    assert.equal(claim!.id, job.id);
    await exports.artifacts.execute(actor, {
      id: job.id,
      workerId: claim!.lease_owner!,
      token: claim!.fencing_token,
    });
    const result = await exports.artifacts.get(actor, job.id),
      bytes = Buffer.from(result.bytes!, 'base64');
    assert.equal((result.toolchain.manifest as { proxiesUsed: boolean }).proxiesUsed, false);
    if (format === 'mp4') mp4 = bytes;
    if (format === 'vtt') assert.match(bytes.toString(), /00:00:00.500 --> 00:00:01.500/);
    if (format === 'srt') assert.match(bytes.toString(), /00:00:00,500 --> 00:00:01,500/);
    if (format === 'json')
      assert.equal(
        JSON.parse(bytes.toString()).sourceVersions[video.imported!.id],
        video.asset!.versionId,
      );
    await writeFile('artifacts/stage116/animatic.' + format, bytes);
    await writeFile(
      'artifacts/stage116/' + format + '.manifest.json',
      JSON.stringify(result.toolchain, null, 2),
    );
  }
  const probe = spawnSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-count_frames',
      '-show_streams',
      '-show_format',
      '-of',
      'json',
      'artifacts/stage116/animatic.mp4',
    ],
    { windowsHide: true, encoding: 'utf8' },
  );
  assert.equal(probe.status, 0);
  const metadata = JSON.parse(probe.stdout);
  assert.equal(Number(metadata.format.duration), 2);
  assert.equal(
    metadata.streams.find((s: { codec_type: string }) => s.codec_type === 'video').nb_read_frames,
    '48',
  );
  const pcm = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      'artifacts/stage116/animatic.mp4',
      '-vn',
      '-ac',
      '1',
      '-ar',
      '48000',
      '-f',
      's16le',
      'pipe:1',
    ],
    { windowsHide: true },
  ).stdout;
  function rms(a: number, b: number) {
    let n = 0;
    for (let i = a * 48000; i < b * 48000; i++) {
      const v = pcm.readInt16LE(i * 2);
      n += v * v;
    }
    return Math.sqrt(n / ((b - a) * 48000));
  }
  assert.ok(rms(0, 0.25) < 2);
  assert.ok(rms(0.75, 1.25) > 200);
  assert.ok(rms(1.75, 2) < 2);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(
      '<video controls muted style="width:640px" src="data:video/mp4;base64,' +
        mp4.toString('base64') +
        '"></video>',
    );
    await page.locator('video').evaluate(async (element) => {
      const v = element as HTMLVideoElement;
      await v.play();
      await new Promise((r) => setTimeout(r, 300));
      v.pause();
      v.currentTime = 1;
    });
    await page.waitForTimeout(150);
    await page.locator('video').screenshot({ path: 'artifacts/stage116/playback.png' });
  } finally {
    await browser.close();
  }
  await writeFile(
    'artifacts/stage116/probe.json',
    JSON.stringify({ metadata, rms: [rms(0, 0.25), rms(0.75, 1.25), rms(1.75, 2)] }, null, 2),
  );
}
