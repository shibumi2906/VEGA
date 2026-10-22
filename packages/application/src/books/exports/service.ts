import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, rightsBlockers, type LicenseTerms } from '@vega/domain';
import type { WorkScope } from '@vega/persistence';
import { Books } from '../service.js';
import { BookRenderer, type BookExportDocument } from './renderer.js';
import { Jobs, type Lease } from '../../operations/jobs/service.js';
import { Assets, digest } from '../../assets/service.js';
import { Rights } from '../../rights/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class BookExports {
  readonly jobs: Jobs;
  constructor(
    readonly books: Books,
    readonly renderer: BookRenderer = new BookRenderer(),
    readonly assets?: Assets,
  ) {
    this.jobs = new Jobs(books.works.projects);
  }
  create(actor: Actor, scope: WorkScope, revisionId: string, format: string) {
    if (!['epub', 'docx', 'pdf'].includes(format))
      throw new IdentityError(422, 'EXPORT_FORMAT_INVALID');
    return this.books.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const book = await this.books.get(actor, scope, revisionId);
        await this.books.works.projects.access.require(
          c,
          this.books.works.projects.principal(actor),
          'works.export',
          scope,
        );
        const resources: BookExportDocument['resources'] = [];
        for (const id of new Set(
          book.nodes
            .filter((n) => n.data.type === 'illustration')
            .map((n) => String(n.data.assetVersionId)),
        )) {
          if (!this.assets) throw new IdentityError(409, 'BOOK_RESOURCES_UNAVAILABLE');
          const version = await new Rights(this.assets).version(c, actor, id);
          if (version.project_id !== scope.projectId)
            throw new IdentityError(422, 'BOOK_RESOURCE_SCOPE_INVALID');
          const license = (
            await c.query<{ terms: LicenseTerms }>(
              'SELECT terms FROM license_versions WHERE organization_id=$1 AND asset_version_id=$2 ORDER BY version DESC LIMIT 1',
              [actor.organizationId, id],
            )
          ).rows[0];
          if (
            rightsBlockers(license?.terms ?? null, {
              territory: '*',
              channel: 'book',
              ai: false,
              at: new Date().toISOString(),
            }).length
          )
            throw new IdentityError(409, 'BOOK_RESOURCE_RIGHTS_BLOCKED');
          const upload = await this.assets.downloadable(actor, version.upload_id);
          if (upload.mime !== 'image/png') throw new IdentityError(422, 'BOOK_IMAGE_PNG_REQUIRED');
          const bytes = await this.assets.storage.get(upload.final_key!);
          if (digest(bytes) !== upload.expected_hash)
            throw new IdentityError(409, 'BOOK_RESOURCE_HASH_CONFLICT');
          resources.push({ versionId: id, mime: upload.mime, bytes: bytes.toString('base64') });
        }
        const document: BookExportDocument = {
          revisionId: book.id,
          hash: book.hash,
          nodes: book.nodes,
          resources,
        };
        if (Buffer.byteLength(JSON.stringify(document)) > 12000000)
          throw new IdentityError(422, 'BOOK_EXPORT_SIZE_LIMIT');
        const id = randomUUID();
        await c.query(
          "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'book.export',$5,$6)",
          [
            id,
            actor.organizationId,
            scope.projectId,
            actor.userId,
            JSON.stringify({ items: [revisionId] }),
            contentHash(canonicalJson(document)),
          ],
        );
        await c.query(
          'INSERT INTO book_exports(job_id,organization_id,project_id,work_id,branch_id,revision_id,format,document) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            id,
            actor.organizationId,
            scope.projectId,
            scope.workId,
            scope.branchId,
            revisionId,
            format,
            JSON.stringify(document),
          ],
        );
        return { id, state: 'queued', revisionId };
      },
    );
  }
  async execute(actor: Actor, lease: Lease) {
    const row = await this.books.works.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      return (
        await c.query<{ document: BookExportDocument; format: string }>(
          'SELECT document,format FROM book_exports WHERE job_id=$1',
          [lease.id],
        )
      ).rows[0]!;
    });
    const result = await this.renderer.render(row.format, row.document);
    if (!result.bytes.length || result.bytes.length > 16777216)
      throw new Error('BOOK_EXPORT_SIZE_INVALID');
    return this.books.works.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      const hash = digest(result.bytes);
      await c.query('UPDATE book_exports SET artifact=$2,toolchain=$3 WHERE job_id=$1', [
        lease.id,
        result.bytes,
        JSON.stringify(result.toolchain),
      ]);
      await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
      await c.query(
        "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
        [lease.id, JSON.stringify({ artifactHash: hash, revisionId: row.document.revisionId })],
      );
      return { artifactHash: hash };
    });
  }
  get(actor: Actor, id: string) {
    return this.books.works.projects.run(actor, async (c) => {
      const job = await this.jobs.load(c, actor, id);
      const row = (await c.query('SELECT * FROM book_exports WHERE job_id=$1', [id])).rows[0];
      if (!row) throw new IdentityError(404, 'BOOK_EXPORT_NOT_FOUND');
      await this.books.works.projects.access.require(
        c,
        this.books.works.projects.principal(actor),
        'works.export',
        { organizationId: actor.organizationId, projectId: row.project_id, workId: row.work_id },
      );
      return {
        id,
        state: job.state,
        format: row.format,
        revisionId: row.revision_id,
        artifactHash: row.artifact_hash,
        toolchain: row.toolchain,
        bytes: row.artifact?.toString('base64') ?? null,
      };
    });
  }
}
