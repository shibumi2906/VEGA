import { Products } from '../../products/service.js';
import { Education } from '../../education/service.js';
import { Storyboards } from '../../storyboard/service.js';
import { MediaSources } from '../../media/sources.js';
import { MediaTimelines } from '../../media/timeline.js';
import { Narratives } from '../../narrative/service.js';
import { Layouts } from '../../layout/service.js';
import type { LayoutPayload } from '@vega/rendering/layout';
import type { NarrativePackage } from '@vega/domain';
import type { MediaTimeline, VersionRef } from '@vega/domain';
import type { StoryboardDocument } from '@vega/domain';
import type { LearnerDocument, TeacherKey } from '@vega/domain';
import type { ProductDocument } from '@vega/domain';
import { Coloring } from '../../coloring/service.js';
import type { PoolClient } from '@vega/persistence';
import type { ColoringDocument } from '@vega/domain';
import { digest } from '../../assets/service.js';
import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  rightsBlockers,
  letteringIssues,
  comicIssues,
  type ComicDocument,
  type LicenseTerms,
} from '@vega/domain';
import { Comics } from '../service.js';
import { Jobs, type Lease } from '../../operations/jobs/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import type { PublicationContent } from '../../releases/publication.js';
export interface ComicExportDocument {
  kind: 'comic';
  sourceId: string;
  sourceHash: string;
  content: ComicDocument;
  languageLayerId: string | null;
  artworkHash: string;
  resources: {
    versionId: string;
    mime: string;
    bytes: string;
    hash: string;
    rights: LicenseTerms;
    licenseVersionId: string;
  }[];
}
export type LayoutExportDocument = Omit<
  ComicExportDocument,
  'kind' | 'content' | 'languageLayerId'
> & {
  kind: 'layout';
  content: LayoutPayload & { sourceRefs: VersionRef[] };
  languageLayerId: null;
};
export type ColoringExportDocument = Omit<
  ComicExportDocument,
  'kind' | 'content' | 'languageLayerId'
> & {
  kind: 'coloring';
  content: ColoringDocument;
  languageLayerId: null;
  review?: { actorId: string; reason: string; issues: unknown[] };
};
export type StudioExportDocument =
  | LayoutExportDocument
  | ColoringExportDocument
  | (Omit<ComicExportDocument, 'kind' | 'content' | 'languageLayerId'> & {
      kind: 'publication';
      content: PublicationContent;
      languageLayerId: null;
    })
  | (Omit<ComicExportDocument, 'kind' | 'content' | 'languageLayerId'> & {
      kind: 'narrative';
      content: NarrativePackage;
      languageLayerId: null;
    })
  | (Omit<ComicExportDocument, 'kind' | 'content' | 'languageLayerId'> & {
      kind: 'media';
      content: {
        timeline: MediaTimeline;
        profile: 'h264-aac-720p-v1';
        sourceVersions: Record<string, string>;
        sourceRefs: VersionRef[];
      };
      languageLayerId: null;
    })
  | (Omit<ComicExportDocument, 'kind' | 'content' | 'languageLayerId'> & {
      kind: 'storyboard';
      content: StoryboardDocument;
      languageLayerId: null;
    })
  | (Omit<ComicExportDocument, 'kind' | 'content' | 'languageLayerId'> & {
      kind: 'education-learner' | 'education-teacher';
      content: { learner: LearnerDocument; key?: TeacherKey };
      languageLayerId: null;
    })
  | (Omit<ComicExportDocument, 'kind' | 'content' | 'languageLayerId'> & {
      kind: 'product';
      content: ProductDocument;
      languageLayerId: null;
      artifactType: 'production';
    })
  | ComicExportDocument;
export interface StudioRenderer {
  render(
    format: string,
    document: StudioExportDocument,
  ): Promise<{ bytes: Buffer; toolchain: Record<string, unknown> }>;
}
export class ComicExports {
  readonly jobs: Jobs;
  constructor(
    readonly comics: Comics,
    readonly renderer?: StudioRenderer,
  ) {
    this.jobs = new Jobs(comics.projects);
  }
  create(
    actor: Actor,
    projectId: string,
    id: string,
    format: string,
    languageLayerId: string | null,
  ) {
    return this.comics.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.comics.projects.loadActive(c, actor, projectId, 'works.export', true);
        if (!['pdf', 'png', 'web', 'editable'].includes(format))
          throw new IdentityError(422, 'COMIC_EXPORT_FORMAT_INVALID');
        const document = await this.prepare(c, actor, projectId, id, languageLayerId);
        if (Buffer.byteLength(JSON.stringify(document)) > 12000000)
          throw new IdentityError(422, 'STUDIO_EXPORT_SIZE_LIMIT');
        return await this.enqueue(c, actor, projectId, document, format);
      },
    );
  }
  async prepare(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    id: string,
    languageLayerId: string | null,
  ): Promise<ComicExportDocument> {
    const row = await this.comics.get(actor, projectId, id);
    if (languageLayerId && !row.document.languageLayers?.some((l) => l.id === languageLayerId))
      throw new IdentityError(422, 'COMIC_LANGUAGE_INVALID');
    const content = structuredClone(row.document);
    content.languageLayers = (content.languageLayers ?? []).filter((l) => l.id === languageLayerId);
    if (letteringIssues(content).length || comicIssues(content).length)
      throw new IdentityError(409, 'COMIC_PREFLIGHT_BLOCKED');
    if (row.imageLayers.some((l) => !l.approved))
      throw new IdentityError(409, 'COMIC_IMAGE_APPROVAL_REQUIRED');
    const resources: StudioExportDocument['resources'] = [];
    for (const versionId of new Set(content.imageLayers.map((l) => l.assetVersionId))) {
      const asset = await this.comics.bibles.rights.version(c, actor, versionId);
      const license = (
        await c.query<{ id: string; terms: LicenseTerms }>(
          'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
          [actor.organizationId, projectId, versionId],
        )
      ).rows[0];
      if (
        rightsBlockers(license?.terms ?? null, {
          territory: '*',
          channel: 'visual',
          ai: false,
          at: new Date().toISOString(),
        }).length
      )
        throw new IdentityError(409, 'COMIC_EXPORT_RIGHTS_BLOCKED');
      const upload = await this.comics.bibles.rights.uploads.downloadable(actor, asset.upload_id),
        bytes = await this.comics.bibles.rights.uploads.storage.get(upload.final_key!);
      if (digest(bytes) !== upload.expected_hash)
        throw new IdentityError(409, 'RESOURCE_HASH_CONFLICT');
      resources.push({
        versionId,
        mime: 'image/png',
        bytes: bytes.toString('base64'),
        hash: upload.expected_hash,
        rights: license!.terms,
        licenseVersionId: license!.id,
      });
    }
    const document: ComicExportDocument = {
      kind: 'comic',
      sourceId: id,
      sourceHash: row.canonical_hash,
      content,
      languageLayerId,
      resources,
      artworkHash: contentHash(canonicalJson(content.imageLayers)),
    };
    return document;
  }
  async enqueue(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    document: StudioExportDocument,
    format: string,
  ) {
    const job = randomUUID();
    await c.query(
      "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'studio.export',$5,$6)",
      [
        job,
        actor.organizationId,
        projectId,
        actor.userId,
        JSON.stringify({ items: [document.sourceId] }),
        contentHash(canonicalJson(document)),
      ],
    );
    await c.query(
      'INSERT INTO studio_exports(job_id,organization_id,project_id,kind,source_id,format,document) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        job,
        actor.organizationId,
        projectId,
        document.kind,
        document.sourceId,
        format,
        JSON.stringify(document),
      ],
    );
    return { id: job, state: 'queued', artworkHash: document.artworkHash };
  }
  async source(actor: Actor, projectId: string, id: string, kind: string) {
    if (kind === 'layout') return new Layouts(this.comics.bibles.rights).get(actor, projectId, id);
    if (kind === 'narrative') return new Narratives(this.comics.projects).get(actor, projectId, id);
    if (kind === 'media')
      return new MediaTimelines(new MediaSources(this.comics.bibles.rights)).get(
        actor,
        projectId,
        id,
      );
    if (kind === 'storyboard')
      return new Storyboards(this.comics.bibles.rights).get(actor, projectId, id);
    if (kind.startsWith('education-')) {
      const education = new Education(this.comics.bibles.rights);
      return kind === 'education-teacher'
        ? education.getKey(actor, projectId, id)
        : education.get(actor, projectId, id);
    }
    return kind === 'product'
      ? new Products(this.comics.bibles.rights).get(actor, projectId, id)
      : kind === 'coloring'
        ? new Coloring(this.comics.bibles.rights).get(actor, projectId, id)
        : this.comics.get(actor, projectId, id);
  }
  async currentRights(actor: Actor, projectId: string, document: StudioExportDocument) {
    await this.comics.projects.run(actor, async (c) => {
      await this.comics.projects.load(c, actor, projectId, 'works.export');
      for (const resource of document.resources) {
        const asset = await this.comics.bibles.rights.version(c, actor, resource.versionId);
        if (asset.project_id !== projectId)
          throw new IdentityError(409, 'COMIC_EXPORT_SCOPE_INVALID');
        const latest = (
          await c.query<{ terms: LicenseTerms }>(
            'SELECT terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
            [actor.organizationId, projectId, resource.versionId],
          )
        ).rows[0];
        if (
          rightsBlockers(latest?.terms ?? null, {
            territory: '*',
            channel: document.kind === 'media' ? 'media' : 'visual',
            ai: false,
            at: new Date().toISOString(),
          }).length
        )
          throw new IdentityError(409, 'COMIC_EXPORT_RIGHTS_BLOCKED');
      }
    });
  }
  async verifySource(actor: Actor, projectId: string, document: StudioExportDocument) {
    if (document.kind === 'publication') {
      for (const part of document.content.parts)
        await this.source(actor, projectId, part.sourceId, part.kind);
    } else {
      await this.source(actor, projectId, document.sourceId, document.kind);
    }
    await this.currentRights(actor, projectId, document);
  }
  async execute(actor: Actor, lease: Lease) {
    const row = await this.comics.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      return (
        await c.query<{
          document: StudioExportDocument;
          format: string;
          source_id: string;
          project_id: string;
        }>('SELECT * FROM studio_exports WHERE job_id=$1', [lease.id])
      ).rows[0]!;
    });
    if (!this.renderer) throw new Error('STUDIO_RENDERER_UNAVAILABLE');
    // Recheck current rights/approval/source access immediately before producing the artifact.
    await this.verifySource(actor, row.project_id, row.document);
    let result;
    const renewal =
      row.document.kind === 'publication'
        ? setInterval(() => void this.jobs.heartbeat(actor, lease).catch(() => {}), 10000)
        : undefined;
    try {
      result = await this.renderer.render(row.format, row.document);
    } catch (error) {
      if (row.document.kind !== 'publication' || !(error instanceof Error)) throw error;
      const code =
        /^(?:PUBLICATION_|STUDIO_TEXT_OVERFLOW|LAYOUT_PREFLIGHT_BLOCKED)[A-Za-z0-9_:. ,-]{0,500}$/.test(
          error.message,
        )
          ? error.message
          : 'PUBLICATION_RENDER_FAILED';
      return this.comics.projects.run(actor, async (c) => {
        await this.jobs.fenced(c, actor, lease);
        await c.query(
          "UPDATE jobs SET state='failed',result=$2,error_class='schema',lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify({ code })],
        );
        return { artifactHash: null };
      });
    } finally {
      clearInterval(renewal);
    }
    if (!result.bytes.length || result.bytes.length > 16777216)
      throw new Error('STUDIO_ARTIFACT_SIZE_LIMIT');
    return this.comics.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      if (row.document.kind === 'publication')
        await this.verifySource(actor, row.project_id, row.document);
      await c.query('UPDATE studio_exports SET artifact=$2,toolchain=$3 WHERE job_id=$1', [
        lease.id,
        result.bytes,
        JSON.stringify(result.toolchain),
      ]);
      await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
      await c.query(
        "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
        [
          lease.id,
          JSON.stringify({
            artifactHash: digest(result.bytes),
            artworkHash: row.document.artworkHash,
          }),
        ],
      );
      return { artifactHash: digest(result.bytes) };
    });
  }
  get(actor: Actor, id: string) {
    return this.comics.projects.run(actor, async (c) => {
      const job = await this.jobs.load(c, actor, id);
      if (job.kind !== 'studio.export') throw new IdentityError(404, 'STUDIO_EXPORT_NOT_FOUND');
      await this.comics.projects.load(c, actor, job.project_id, 'works.export');
      const row = (await c.query('SELECT * FROM studio_exports WHERE job_id=$1', [id])).rows[0];
      await this.verifySource(actor, job.project_id, row.document);
      return {
        id,
        state: job.state,
        format: row.format,
        artifactHash: row.artifact_hash,
        toolchain: row.toolchain,
        ...(row.document.kind === 'publication' ? { report: job.result } : {}),
        bytes: row.artifact?.toString('base64') ?? null,
      };
    });
  }
}
