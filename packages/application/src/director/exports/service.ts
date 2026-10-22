import { randomUUID, createHash } from 'node:crypto';
import { canonicalJson, contentHash, type DirectorDocument } from '@vega/domain';
import { directorView, directorJson, directorCsv } from '@vega/rendering/director';
import type { WorkScope } from '@vega/persistence';
import { Director } from '../service.js';
import { DockerScanner } from '../../assets/scanner.js';
import { Jobs, type Lease } from '../../operations/jobs/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class DirectorRenderer {
  readonly runner = new DockerScanner('vega-converter:local', 30000, 24 * 1024 * 1024);
  async render(
    format: string,
    document: DirectorDocument,
  ): Promise<{ bytes: Buffer; toolchain: Record<string, unknown> }> {
    if (format === 'json')
      return {
        bytes: Buffer.from(directorJson(document)),
        toolchain: { renderer: 'vega-director-json-1' },
      };
    if (format === 'csv')
      return {
        bytes: Buffer.from('\ufeff' + directorCsv(document)),
        toolchain: {
          renderer: 'vega-director-csv-1',
          nestedFields: 'JSON strings',
          roundtrip: 'Use canonical JSON',
        },
      };
    if (format !== 'docx') throw new Error('DIRECTOR_EXPORT_FORMAT_UNSUPPORTED');
    const result = await this.runner.run({
      operation: 'render_director_docx',
      document: directorView(document),
    });
    if (typeof result.bytes !== 'string' || typeof result.toolchain !== 'string')
      throw new Error('DIRECTOR_RENDER_FAILED');
    const bytes = Buffer.from(result.bytes, 'base64');
    if (bytes.subarray(0, 2).toString() !== 'PK') throw new Error('DIRECTOR_RENDER_FAILED');
    return { bytes, toolchain: { renderer: result.toolchain, font: 'Arial (consumer supplied)' } };
  }
}
export class DirectorExports {
  readonly jobs: Jobs;
  constructor(
    readonly director: Director,
    readonly renderer: DirectorRenderer = new DirectorRenderer(),
  ) {
    this.jobs = new Jobs(director.works.projects);
  }
  create(actor: Actor, scope: WorkScope, id: string, format: string) {
    if (!['json', 'csv', 'docx', 'pdf'].includes(format))
      throw new IdentityError(422, 'EXPORT_FORMAT_INVALID');
    return this.director.works.projects.run(actor, async (c) => {
      await this.director.works.authorize(c, actor, scope);
      await this.director.works.projects.access.require(
        c,
        this.director.works.projects.principal(actor),
        'works.export',
        scope,
      );
      const row = (
        await c.query<{ document: DirectorDocument }>(
          'SELECT document FROM director_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5',
          [actor.organizationId, scope.projectId, scope.workId, scope.branchId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'DIRECTOR_NOT_FOUND');
      const jobId = randomUUID();
      await c.query(
        "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'director.export',$5,$6)",
        [
          jobId,
          actor.organizationId,
          scope.projectId,
          actor.userId,
          JSON.stringify({ items: [id] }),
          contentHash(canonicalJson(row.document)),
        ],
      );
      await c.query(
        'INSERT INTO director_exports(job_id,organization_id,project_id,work_id,branch_id,document_id,format,document) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          jobId,
          actor.organizationId,
          scope.projectId,
          scope.workId,
          scope.branchId,
          id,
          format,
          JSON.stringify(row.document),
        ],
      );
      return { id: jobId, state: 'queued' };
    });
  }
  async execute(actor: Actor, lease: Lease) {
    const row = await this.director.works.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      const row = (
        await c.query<{ document: DirectorDocument; format: string }>(
          'SELECT document,format FROM director_exports WHERE job_id=$1',
          [lease.id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'EXPORT_NOT_FOUND');
      return row;
    });
    const result = await this.renderer.render(row.format, row.document);
    if (!result.bytes.length || result.bytes.length > 16777216)
      throw new Error('EXPORT_SIZE_INVALID');
    return this.director.works.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      const hash = createHash('sha256').update(result.bytes).digest('hex');
      await c.query('UPDATE director_exports SET artifact=$2,toolchain=$3 WHERE job_id=$1', [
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
    return this.director.works.projects.run(actor, async (c) => {
      const job = await this.jobs.load(c, actor, id),
        row = (await c.query('SELECT * FROM director_exports WHERE job_id=$1', [id])).rows[0];
      if (!row) throw new IdentityError(404, 'EXPORT_NOT_FOUND');
      return {
        id,
        state: job.state,
        format: row.format,
        revisionId: row.document_id,
        artifactHash: row.artifact_hash,
        toolchain: row.toolchain,
        bytes: row.artifact?.toString('base64') ?? null,
      };
    });
  }
}
