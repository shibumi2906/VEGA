import { canonicalJson, contentHash, rightsBlockers, type LicenseTerms } from '@vega/domain';
import { Education } from '../service.js';
import {
  ComicExports,
  type StudioExportDocument,
  type StudioRenderer,
} from '../../comics/exports/service.js';
import { Comics } from '../../comics/service.js';
import { VisualBibles } from '../../visual/bible.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { digest } from '../../assets/service.js';

export class EducationExports {
  readonly artifacts: ComicExports;
  constructor(
    readonly education: Education,
    renderer?: StudioRenderer,
  ) {
    this.artifacts = new ComicExports(new Comics(new VisualBibles(education.rights)), renderer);
  }
  create(
    actor: Actor,
    projectId: string,
    id: string,
    audience: 'learner' | 'teacher',
    format: string,
  ) {
    return this.education.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.education.projects.loadActive(c, actor, projectId, 'works.export', true);
        if (!['learner', 'teacher'].includes(audience) || !['docx', 'pdf', 'json'].includes(format))
          throw new IdentityError(422, 'EDUCATION_EXPORT_FORMAT_INVALID');
        const key =
          audience === 'teacher' ? await this.education.getKey(actor, projectId, id) : null;
        const learner = await this.education.get(
          actor,
          projectId,
          key?.document.learnerRevisionId ?? id,
        );
        if (!learner.approved) throw new IdentityError(409, 'EDUCATION_APPROVAL_REQUIRED');
        const resources: StudioExportDocument['resources'] = [];
        for (const versionId of new Set(
          learner.document.tasks.flatMap((t) => t.illustrations.map((i) => i.assetVersionId)),
        )) {
          const asset = await this.education.rights.version(c, actor, versionId);
          const license = (
            await c.query<{ id: string; terms: LicenseTerms }>(
              'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
              [actor.organizationId, projectId, versionId],
            )
          ).rows[0];
          if (
            asset.project_id !== projectId ||
            rightsBlockers(license?.terms ?? null, {
              territory: '*',
              channel: 'visual',
              ai: false,
              at: new Date().toISOString(),
            }).length
          )
            throw new IdentityError(409, 'EDUCATION_EXPORT_RIGHTS_BLOCKED');
          const upload = await this.education.rights.uploads.downloadable(actor, asset.upload_id);
          const bytes = await this.education.rights.uploads.storage.get(upload.final_key!);
          if (upload.mime !== 'image/png' || digest(bytes) !== upload.expected_hash)
            throw new IdentityError(409, 'EDUCATION_RESOURCE_INVALID');
          resources.push({
            versionId,
            mime: upload.mime,
            bytes: bytes.toString('base64'),
            hash: upload.expected_hash,
            rights: license!.terms,
            licenseVersionId: license!.id,
          });
        }
        const content = { learner: learner.document, ...(key ? { key: key.document } : {}) };
        const document: StudioExportDocument = {
          kind: audience === 'teacher' ? 'education-teacher' : 'education-learner',
          sourceId: id,
          sourceHash: key?.hash ?? learner.hash,
          content,
          languageLayerId: null,
          resources,
          artworkHash: contentHash(canonicalJson(resources.map((r) => r.hash))),
        };
        if (Buffer.byteLength(JSON.stringify(document)) > 12000000)
          throw new IdentityError(422, 'STUDIO_EXPORT_SIZE_LIMIT');
        return this.artifacts.enqueue(c, actor, projectId, document, format);
      },
    );
  }
}
