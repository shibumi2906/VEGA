import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import {
  AssetScanner,
  DockerScanner,
  digest,
  type Rights,
  type Actor,
} from '../../../packages/application/dist/index.js';
export async function originalImage(rights: Rights, actor: Actor, projectId: string) {
  const bytes = await readFile('tests/fixtures/studios/visual/reference.png'),
    hash = digest(bytes),
    upload = await rights.uploads.create(actor, projectId, {
      filename: 'original.png',
      mime: 'image/png',
      hash,
      size: bytes.length,
    });
  async function* body() {
    yield bytes;
  }
  await rights.uploads.upload(actor, upload.id, body());
  await rights.uploads.finalize(actor, upload.id, hash);
  assert.equal(
    (await new AssetScanner(rights.uploads, new DockerScanner()).scan(actor, upload.id)).state,
    'clean',
  );
  const asset = await rights.addAsset(actor, upload.id, 'Original image', {
    source: 'synthetic fixture',
  });
  const license = await rights.license(actor, asset.versionId, {
    holder: { kind: 'person', name: 'Synthetic owner' },
    territories: ['*'],
    channels: ['*'],
    ai: false,
    validFrom: '2020-01-01T00:00:00Z',
    validUntil: '2099-01-01T00:00:00Z',
    basis: 'owned',
  });
  return { ...asset, uploadId: upload.id, hash, licenseVersionId: license.id };
}
