import { randomUUID } from 'node:crypto';
import { Rights } from '../service.js';
import { DockerScanner } from '../../assets/scanner.js';
import { digest } from '../../assets/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class RightsFindings {
  readonly runner = new DockerScanner('vega-converter:local', 10000, 4096);
  constructor(readonly rights: Rights) {}
  compare(actor: Actor, projectId: string, sourceVersionId: string, candidateVersionId: string) {
    return this.rights.uploads.projects.run(actor, async (c) => {
      await this.rights.uploads.projects.loadActive(c, actor, projectId, 'works.write', true);
      const evidence = [];
      for (const versionId of [sourceVersionId, candidateVersionId]) {
        const asset = await this.rights.version(c, actor, versionId);
        if (asset.project_id !== projectId)
          throw new IdentityError(422, 'FINDING_RESOURCE_SCOPE_INVALID');
        const upload = await this.rights.uploads.downloadable(actor, asset.upload_id);
        if (upload.mime !== 'image/png') throw new IdentityError(422, 'FINDING_PNG_REQUIRED');
        const bytes = await this.rights.uploads.storage.get(upload.final_key!);
        if (digest(bytes) !== upload.expected_hash)
          throw new IdentityError(409, 'FINDING_HASH_CONFLICT');
        const result = await this.runner.run({
          operation: 'image_fingerprint',
          bytes: bytes.toString('base64'),
        });
        if (typeof result.fingerprint !== 'string' || !/^[a-f0-9]{16}$/.test(result.fingerprint))
          throw new IdentityError(409, 'FINDING_ANALYSIS_FAILED');
        const license = (
          await c.query(
            'SELECT id FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
            [actor.organizationId, projectId, versionId],
          )
        ).rows[0];
        evidence.push({
          versionId,
          hash: upload.expected_hash,
          licenseVersionId: license?.id ?? null,
          method: 'dhash-8x8-v1',
          fingerprint: result.fingerprint,
          width: result.width,
          height: result.height,
        });
      }
      let bits = BigInt('0x' + evidence[0]!.fingerprint) ^ BigInt('0x' + evidence[1]!.fingerprint),
        distance = 0;
      while (bits) {
        distance += Number(bits & 1n);
        bits >>= 1n;
      }
      const finding = {
          resources: evidence,
          hammingDistance: distance,
          similarity: 1 - distance / 64,
          legalConclusion: false,
          externalMonitoring: false,
          notificationsSent: 0,
          limitation:
            'Coarse local pixel fingerprint; human reference review required, no identity or copyright inference',
        },
        id = randomUUID();
      await c.query(
        'INSERT INTO rights_similarity_findings(id,organization_id,project_id,evidence,created_by) VALUES($1,$2,$3,$4,$5)',
        [id, actor.organizationId, projectId, JSON.stringify(finding), actor.userId],
      );
      return { id, ...finding };
    });
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.rights.uploads.projects.run(actor, async (c) => {
      await this.rights.uploads.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query(
          'SELECT * FROM rights_similarity_findings WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'FINDING_NOT_FOUND');
      for (const r of row.evidence.resources) {
        const asset = await this.rights.version(c, actor, r.versionId);
        await this.rights.uploads.downloadable(actor, asset.upload_id);
      }
      return {
        ...row,
        reviews: (
          await c.query(
            'SELECT id,decision,notes,created_by FROM rights_similarity_reviews WHERE organization_id=$1 AND project_id=$2 AND finding_id=$3 ORDER BY created_at',
            [actor.organizationId, projectId, id],
          )
        ).rows,
      };
    });
  }
  async review(actor: Actor, projectId: string, id: string, decision: string, notes: string) {
    await this.get(actor, projectId, id);
    return this.rights.uploads.projects.run(actor, async (c) => {
      await this.rights.uploads.projects.loadActive(c, actor, projectId, 'works.write', true);
      if (
        !['similar', 'different', 'uncertain'].includes(decision) ||
        !notes?.trim() ||
        notes.length > 4000
      )
        throw new IdentityError(422, 'FINDING_REVIEW_REQUIRED');
      const reviewId = randomUUID();
      await c.query(
        'INSERT INTO rights_similarity_reviews(id,organization_id,project_id,finding_id,decision,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [reviewId, actor.organizationId, projectId, id, decision, notes, actor.userId],
      );
      return { id: reviewId, legalConclusion: false, notificationsSent: 0 };
    });
  }
}
