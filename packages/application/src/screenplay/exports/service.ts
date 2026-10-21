import { randomUUID, createHash } from 'node:crypto';
import { canonicalJson, contentHash } from '@vega/domain';
import {
  exportDocument,
  renderText,
  screenplayCsv,
  type ExportDocument,
  type ExportProfile,
} from '@vega/rendering/exports';
import type { WorkScope } from '@vega/persistence';
import { Works } from '../../works/service.js';
import { Jobs, type Lease } from '../../operations/jobs/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { DockerScanner } from '../../assets/scanner.js';
export interface ExportRenderer {
  render(
    format: string,
    document: ExportDocument,
  ): Promise<{ bytes: Buffer; toolchain: Record<string, unknown> }>;
}
export class DocxRenderer implements ExportRenderer {
  readonly runner = new DockerScanner('vega-converter:local', 30000, 24 * 1024 * 1024);
  async render(
    format: string,
    document: ExportDocument,
  ): Promise<{ bytes: Buffer; toolchain: Record<string, unknown> }> {
    if (format === 'csv')
      return {
        bytes: Buffer.from('\ufeff' + screenplayCsv(document), 'utf8'),
        toolchain: {
          renderer: 'vega-csv-1',
          encoding: 'utf-8-bom',
          formulaPolicy: 'apostrophe-prefix',
        },
      };
    if (['rtf', 'txt', 'json'].includes(format))
      return {
        bytes: Buffer.from(renderText(format, document), 'utf8'),
        toolchain: { renderer: 'vega-text-1', encoding: 'utf-8', layout: document.layout },
      };
    if (format !== 'docx') throw new Error('EXPORT_FORMAT_UNSUPPORTED');
    const result = await this.runner.run({ operation: 'render_docx', document });
    if (typeof result.bytes !== 'string' || typeof result.toolchain !== 'string')
      throw new Error('EXPORT_RENDER_FAILED');
    const bytes = Buffer.from(result.bytes, 'base64');
    if (bytes.subarray(0, 2).toString() !== 'PK') throw new Error('EXPORT_RENDER_FAILED');
    return {
      bytes,
      toolchain: {
        renderer: result.toolchain,
        layout: document.layout,
        font: 'Courier New (consumer supplied)',
      },
    };
  }
}
export class ScreenplayExports {
  readonly jobs: Jobs;
  constructor(
    readonly works: Works,
    readonly renderer: ExportRenderer = new DocxRenderer(),
  ) {
    this.jobs = new Jobs(works.projects);
  }
  create(
    actor: Actor,
    scope: WorkScope,
    revisionId: string,
    format: string,
    profile: ExportProfile,
  ) {
    if (!['docx', 'rtf', 'txt', 'json', 'pdf', 'csv'].includes(format))
      throw new IdentityError(422, 'EXPORT_FORMAT_INVALID');
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope);
      await this.works.projects.access.require(
        c,
        this.works.projects.principal(actor),
        'works.export',
        scope,
      );
      const revision = await this.works.read(c, scope, revisionId);
      let resolved = profile;
      if (profile.productionSetId) {
        const set = (
          await c.query(
            'SELECT baseline,label,revision_date::text,color FROM screenplay_production WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5',
            [
              scope.organizationId,
              scope.projectId,
              scope.workId,
              scope.branchId,
              profile.productionSetId,
            ],
          )
        ).rows[0];
        if (!set || profile.mode !== 'production')
          throw new IdentityError(422, 'EXPORT_PRODUCTION_SET_INVALID');
        resolved = {
          ...profile,
          baseline: set.baseline,
          production: { label: set.label, date: set.revision_date, color: set.color },
        };
      }
      let document: ExportDocument;
      try {
        document = exportDocument(revision.nodes, resolved);
      } catch {
        throw new IdentityError(422, 'EXPORT_PROFILE_INVALID');
      }
      const id = randomUUID(),
        input = { items: [revisionId] };
      await c.query(
        "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'screenplay.export',$5,$6)",
        [
          id,
          actor.organizationId,
          scope.projectId,
          actor.userId,
          JSON.stringify(input),
          contentHash(canonicalJson(input)),
        ],
      );
      await c.query(
        'INSERT INTO screenplay_exports(job_id,organization_id,project_id,work_id,branch_id,revision_id,source_hash,format,document) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          id,
          actor.organizationId,
          scope.projectId,
          scope.workId,
          scope.branchId,
          revisionId,
          revision.hash,
          format,
          JSON.stringify(document),
        ],
      );
      return { id, state: 'queued', sourceHash: revision.hash };
    });
  }
  async execute(actor: Actor, lease: Lease) {
    const task = await this.works.projects.run(actor, async (c) => {
      const j = await this.jobs.fenced(c, actor, lease);
      if (j.kind !== 'screenplay.export') throw new IdentityError(409, 'JOB_KIND_INVALID');
      const row = (
        await c.query<{
          format: string;
          document: ExportDocument;
          work_id: string;
          branch_id: string;
        }>('SELECT * FROM screenplay_exports WHERE job_id=$1', [j.id])
      ).rows[0]!;
      await this.works.authorize(c, actor, {
        organizationId: actor.organizationId,
        projectId: j.project_id,
        workId: row.work_id,
        branchId: row.branch_id,
      });
      return row;
    });
    await this.jobs.heartbeat(actor, lease);
    const result = await this.renderer.render(task.format, task.document);
    if (!result.bytes.length || result.bytes.length > 16777216)
      throw new Error('EXPORT_SIZE_INVALID');
    return this.works.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      const hash = createHash('sha256').update(result.bytes).digest('hex');
      await c.query('UPDATE screenplay_exports SET artifact=$2,toolchain=$3 WHERE job_id=$1', [
        lease.id,
        result.bytes,
        JSON.stringify(result.toolchain),
      ]);
      await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
      await c.query(
        "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
        [lease.id, JSON.stringify({ artifactHash: hash })],
      );
      return { artifactHash: hash };
    });
  }
  get(actor: Actor, id: string) {
    return this.works.projects.run(actor, async (c) => {
      const j = await this.jobs.load(c, actor, id);
      const row = (await c.query('SELECT * FROM screenplay_exports WHERE job_id=$1', [id])).rows[0];
      if (!row) throw new IdentityError(404, 'EXPORT_NOT_FOUND');
      await this.works.authorize(c, actor, {
        organizationId: actor.organizationId,
        projectId: j.project_id,
        workId: row.work_id,
        branchId: row.branch_id,
      });
      return {
        id,
        state: j.state,
        sourceHash: row.source_hash,
        artifactHash: row.artifact_hash,
        format: row.format,
        toolchain: row.toolchain,
        bytes: row.artifact?.toString('base64') ?? null,
      };
    });
  }
}
