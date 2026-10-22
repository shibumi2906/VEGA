import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import {
  Assets,
  Rights,
  AssetScanner,
  DockerScanner,
  MediaSources,
  digest,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { frameSeconds, validateTimeline } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { aiFixture } from '../ai/fixture.js';
export async function mediaFixture(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await aiFixture(pool, identity, actor),
    assets = new Assets(f.works.projects, storage),
    rights = new Rights(assets),
    sources = new MediaSources(rights);
  await mkdir('artifacts/stage114', { recursive: true });
  async function add(kind: 'video' | 'audio', rate = 24) {
    const path = `artifacts/stage114/${kind}-${rate}.` + (kind === 'video' ? 'mp4' : 'wav');
    const args =
      kind === 'video'
        ? [
            '-f',
            'lavfi',
            '-i',
            `color=c=blue:s=320x180:r=${rate}:d=2`,
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
          ]
        : [
            '-f',
            'lavfi',
            '-i',
            'sine=frequency=440:sample_rate=48000:duration=2',
            '-c:a',
            'pcm_s16le',
          ];
    assert.equal(
      spawnSync('ffmpeg', ['-v', 'error', '-nostdin', ...args, '-y', path], { windowsHide: true })
        .status,
      0,
    );
    const bytes = await readFile(path),
      hash = digest(bytes),
      mime = kind === 'video' ? 'video/mp4' : 'audio/wav',
      upload = await assets.create(actor, f.project.id, {
        filename: kind + (kind === 'video' ? '.mp4' : '.wav'),
        mime,
        hash,
        size: bytes.length,
      });
    async function* body() {
      yield bytes;
    }
    await assets.upload(actor, upload.id, body());
    await assets.finalize(actor, upload.id, hash);
    const scan = await new AssetScanner(assets, new DockerScanner()).scan(actor, upload.id);
    if (rate !== 24) return { scan };
    assert.equal(scan.state, 'clean');
    const asset = await rights.addAsset(actor, upload.id, 'Original ' + kind, {
      source: 'locally synthesized original',
    });
    await rights.license(actor, asset.versionId, {
      holder: { kind: 'person', name: 'Synthetic owner' },
      territories: ['*'],
      channels: ['*'],
      ai: false,
      validFrom: '2020-01-01T00:00:00Z',
      validUntil: '2099-01-01T00:00:00Z',
      basis: 'owned',
    });
    const imported = await sources.import(actor, f.project.id, asset.versionId);
    const row = await sources.get(actor, f.project.id, imported.id);
    assert.equal(row.original_hash, hash);
    assert.equal(digest((await sources.master(actor, f.project.id, asset.versionId)).bytes), hash);
    assert.notEqual(row.proxy_hash, hash);
    await writeFile(
      `artifacts/stage114/${kind}-proxy.` + (kind === 'video' ? 'mp4' : 'wav'),
      row.proxy,
    );
    return { scan, asset, imported, row };
  }
  return { ...f, assets, rights, sources, add };
}
export async function verifyMediaSources(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await mediaFixture(pool, identity, actor, storage);
  await f.add('video');
  await f.add('audio');
  assert.notEqual((await f.add('video', 12)).scan.state, 'clean');
  assert.equal(frameSeconds(30000, { numerator: 30000, denominator: 1001 }), 1001);
  assert.throws(() => frameSeconds(1, { numerator: 0, denominator: 1 }), /FPS/);
  assert.throws(() => validateTimeline({} as Parameters<typeof validateTimeline>[0]), /TIMELINE/);
  const sandbox = await f.sources.runner.run({ operation: 'sandbox_probe' });
  assert.equal(sandbox.network, false);
  assert.equal(sandbox.rootWritable, false);
  assert.equal(sandbox.uid, 65532);
  await writeFile('artifacts/stage114/sandbox.json', JSON.stringify(sandbox));
  const bad = await f.sources.runner.run({
    operation: 'media_import',
    mime: 'video/mp4',
    bytes: Buffer.from('invalid').toString('base64'),
  });
  assert.equal(bad.metadata, undefined);
}
