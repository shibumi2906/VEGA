import type { PoolClient } from '@vega/persistence';
import { Rights } from '../../rights/service.js';
import { DockerScanner } from '../../assets/scanner.js';
import { digest } from '../../assets/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class ImageSearch {
  readonly runner = new DockerScanner('vega-converter:local', 10000, 4096);
  constructor(readonly rights: Rights) {}
  async feature(c: PoolClient, actor: Actor, projectId: string, versionId: string) {
    const asset = await this.rights.version(c, actor, versionId);
    if (asset.project_id !== projectId) throw new IdentityError(404, 'IMAGE_SEARCH_NOT_FOUND');
    const upload = await this.rights.uploads.downloadable(actor, asset.upload_id);
    if (upload.mime !== 'image/png') throw new IdentityError(422, 'IMAGE_SEARCH_PNG_REQUIRED');
    const prior = (
      await c.query<{ fingerprint: string; source_hash: string }>(
        'SELECT * FROM search_image_features WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3',
        [actor.organizationId, projectId, versionId],
      )
    ).rows[0];
    if (prior?.source_hash === upload.expected_hash)
      return { fingerprint: prior.fingerprint, hash: prior.source_hash };
    const bytes = await this.rights.uploads.storage.get(upload.final_key!);
    if (digest(bytes) !== upload.expected_hash) throw new IdentityError(409, 'IMAGE_SEARCH_HASH');
    const result = await this.runner.run({
      operation: 'image_fingerprint',
      bytes: bytes.toString('base64'),
    });
    if (
      result.method !== 'dhash-8x8-v1' ||
      typeof result.fingerprint !== 'string' ||
      !/^[a-f0-9]{16}$/.test(result.fingerprint)
    )
      throw new IdentityError(409, 'IMAGE_SEARCH_FEATURE_FAILED');
    await c.query(
      'INSERT INTO search_image_features(organization_id,project_id,asset_version_id,source_hash,method,fingerprint) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(organization_id,project_id,asset_version_id) DO UPDATE SET source_hash=excluded.source_hash,method=excluded.method,fingerprint=excluded.fingerprint',
      [
        actor.organizationId,
        projectId,
        versionId,
        upload.expected_hash,
        result.method,
        result.fingerprint,
      ],
    );
    return { fingerprint: result.fingerprint, hash: upload.expected_hash };
  }
  query(actor: Actor, projectId: string, sourceId: string) {
    return this.rights.uploads.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.rights.uploads.projects.load(c, actor, projectId, 'works.read');
        const source = await this.feature(c, actor, projectId, sourceId),
          rows = (
            await c.query<{ id: string; name: string; provenance: unknown }>(
              'SELECT v.id,a.name,v.provenance FROM asset_versions v JOIN assets a ON a.id=v.asset_id WHERE v.organization_id=$1 AND v.project_id=$2 AND v.id<>$3 ORDER BY v.id',
              [actor.organizationId, projectId, sourceId],
            )
          ).rows,
          items = [];
        if (rows.length > 200) throw new IdentityError(422, 'IMAGE_SEARCH_CORPUS_LIMIT');
        for (const row of rows) {
          try {
            const candidate = await this.feature(c, actor, projectId, row.id);
            let bits = BigInt('0x' + source.fingerprint) ^ BigInt('0x' + candidate.fingerprint),
              distance = 0;
            while (bits) {
              distance += Number(bits & 1n);
              bits >>= 1n;
            }
            // Repeat source authorization immediately before exposing provenance/counts.
            await this.rights.version(c, actor, row.id);
            if (distance <= 16)
              items.push({
                versionId: row.id,
                sourceHash: candidate.hash,
                name: row.name,
                provenance: row.provenance,
                distance,
                similarity: 1 - distance / 64,
              });
          } catch (e) {
            if (e instanceof IdentityError && [403, 404, 422].includes(e.status)) continue;
            throw e;
          }
        }
        items.sort((a, b) => a.distance - b.distance || a.versionId.localeCompare(b.versionId));
        return {
          items,
          total: items.length,
          method: 'dhash-8x8-v1',
          legalConclusion: false,
          humanReviewRequired: true,
          externalMonitoring: false,
        };
      },
    );
  }
}
