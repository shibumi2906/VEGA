import { randomUUID } from 'node:crypto';
import { canonicalJson, validateSnapshot, type SnapshotNode } from '@vega/domain';
import { screenplayBlockTypes } from '@vega/domain/screenplay';
import type { PoolClient } from '@vega/persistence';
import { IdentityError, type Actor } from '../identity/service.js';
import { Works } from '../works/service.js';
import {
  importHash,
  validateImport,
  validateImportTree,
  type ImportResult,
  type ImportParser,
} from './contract.js';
export interface ImportCorrections {
  blocks: { id: string; type: string; text: string; entityId: string | null }[];
  order: string[];
  reviewedIssues: string[];
  unsupportedConfirmed: boolean;
}
interface Job {
  id: string;
  project_id: string;
  title: string;
  format: string;
  original_hash: string;
  result: ImportResult;
  version: number;
  status: string;
  corrections: ImportCorrections | Record<string, never>;
  committed_work_id: string | null;
  committed_branch_id: string | null;
  committed_revision_id: string | null;
}
export class Imports {
  sourcePage(actor: Actor, projectId: string, id: string, page: number) {
    return this.works.projects
      .run(actor, async (c) => {
        const job = await this.load(c, actor, projectId, id);
        if (!['pdf', 'ocr'].includes(job.format) || !this.parser.sourcePage)
          throw new IdentityError(422, 'IMPORT_NO_PAGE_IMAGE');
        const row = (
          await c.query<{ original: Buffer }>('SELECT original FROM import_jobs WHERE id=$1', [id])
        ).rows[0]!;
        return row.original;
      })
      .then(async (bytes) => ({ page, image: await this.parser.sourcePage!(bytes, page) }));
  }
  constructor(
    readonly works: Works,
    readonly parser: ImportParser,
  ) {}
  async dryRun(
    actor: Actor,
    projectId: string,
    input: { requestKey: string; title: string; format: string; encoding: string; bytes: string },
  ) {
    if (
      !input.title.trim() ||
      input.title.length > 200 ||
      !input.bytes ||
      input.bytes.length > 22369624 ||
      !/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.bytes)
    )
      throw new IdentityError(422, 'IMPORT_INPUT_INVALID');
    const bytes = Buffer.from(input.bytes, 'base64'),
      hash = importHash(canonicalJson(input));
    if (!bytes.length || bytes.length > 16777216)
      throw new IdentityError(422, 'IMPORT_SIZE_INVALID');
    const previous = await this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.write', true);
      return (
        await c.query<{ id: string; request_hash: string }>(
          'SELECT id,request_hash FROM import_jobs WHERE organization_id=$1 AND project_id=$2 AND actor_id=$3 AND request_key=$4',
          [actor.organizationId, projectId, actor.userId, input.requestKey],
        )
      ).rows[0];
    });
    if (previous) {
      if (previous.request_hash !== hash) throw new IdentityError(409, 'IMPORT_KEY_REUSED');
      return this.get(actor, projectId, previous.id);
    }
    let result: ImportResult;
    try {
      result = await this.parser.parse(input.format, bytes, input.encoding);
      validateImport(result);
    } catch {
      throw new IdentityError(422, 'IMPORT_PARSE_FAILED');
    }
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.write', true);
      const id = randomUUID();
      const inserted = await c.query<{ id: string; request_hash: string }>(
        "INSERT INTO import_jobs(id,organization_id,project_id,actor_id,request_key,request_hash,format,encoding,title,original,result,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'review') ON CONFLICT(organization_id,project_id,actor_id,request_key) DO NOTHING RETURNING id,request_hash",
        [
          id,
          actor.organizationId,
          projectId,
          actor.userId,
          input.requestKey,
          hash,
          input.format,
          input.encoding,
          input.title,
          bytes,
          JSON.stringify(result),
        ],
      );
      const row =
        inserted.rows[0] ??
        (
          await c.query<{ id: string; request_hash: string }>(
            'SELECT id,request_hash FROM import_jobs WHERE organization_id=$1 AND project_id=$2 AND actor_id=$3 AND request_key=$4',
            [actor.organizationId, projectId, actor.userId, input.requestKey],
          )
        ).rows[0]!;
      if (row.request_hash !== hash) throw new IdentityError(409, 'IMPORT_KEY_REUSED');
      return this.load(c, actor, projectId, row.id);
    });
  }
  async load(c: PoolClient, actor: Actor, projectId: string, id: string, write = false) {
    await this.works.projects.load(
      c,
      actor,
      projectId,
      write ? 'works.write' : 'works.read',
      write,
    );
    const row = (
      await c.query<Job>(
        'SELECT id,project_id,title,format,original_hash,result,version,status,corrections,committed_work_id,committed_branch_id,committed_revision_id FROM import_jobs WHERE organization_id=$1 AND project_id=$2 AND actor_id=$3 AND id=$4' +
          (write ? ' FOR UPDATE' : ''),
        [actor.organizationId, projectId, actor.userId, id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'IMPORT_NOT_FOUND');
    return row;
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.works.projects.run(actor, (c) => this.load(c, actor, projectId, id));
  }
  correct(
    actor: Actor,
    projectId: string,
    id: string,
    input: { expectedVersion: number; corrections: ImportCorrections },
  ) {
    return this.works.projects.run(actor, async (c) => {
      const job = await this.load(c, actor, projectId, id, true);
      this.editable(job, input.expectedVersion);
      const corrections = input.corrections,
        ids = new Set(job.result.blocks.map((b) => b.id));
      if (
        corrections.blocks.length !== ids.size ||
        new Set(corrections.blocks.map((b) => b.id)).size !== ids.size ||
        corrections.blocks.some(
          (b) =>
            !ids.has(b.id) ||
            !(screenplayBlockTypes as readonly string[]).includes(b.type) ||
            typeof b.text !== 'string' ||
            b.text.length > 100000,
        ) ||
        corrections.order.length !== ids.size ||
        new Set(corrections.order).size !== ids.size ||
        corrections.order.some((id) => !ids.has(id)) ||
        new Set(corrections.reviewedIssues).size !== corrections.reviewedIssues.length ||
        corrections.reviewedIssues.some((id) => !job.result.issues.some((i) => i.id === id))
      )
        throw new IdentityError(422, 'IMPORT_CORRECTIONS_INVALID');
      // Entity corrections must resolve to the current project's scoped canon.
      for (const b of corrections.blocks)
        if (b.entityId) {
          const found = await c.query(
            'SELECT 1 FROM canon_entities WHERE organization_id=$1 AND project_id=$2 AND id=$3',
            [actor.organizationId, projectId, b.entityId],
          );
          if (!found.rowCount) throw new IdentityError(422, 'IMPORT_ENTITY_INVALID');
        }
      await c.query('UPDATE import_jobs SET corrections=$2,version=version+1 WHERE id=$1', [
        id,
        JSON.stringify(corrections),
      ]);
      return { id, version: job.version + 1 };
    });
  }
  private editable(job: Job, version: number) {
    if (job.status !== 'review') throw new IdentityError(409, 'IMPORT_TERMINAL');
    if (job.version !== version) throw new IdentityError(412, 'IMPORT_VERSION_CONFLICT');
  }
  cancel(actor: Actor, projectId: string, id: string, expectedVersion: number) {
    return this.works.projects.run(actor, async (c) => {
      const j = await this.load(c, actor, projectId, id, true);
      this.editable(j, expectedVersion);
      await c.query("UPDATE import_jobs SET status='cancelled',version=version+1 WHERE id=$1", [
        id,
      ]);
      return { id, status: 'cancelled' };
    });
  }
  commit(
    actor: Actor,
    projectId: string,
    id: string,
    input: { expectedVersion: number; confirm: boolean },
  ) {
    return this.works.projects.run(actor, async (c) => {
      const job = await this.load(c, actor, projectId, id, true);
      if (job.status === 'committed')
        return {
          workId: job.committed_work_id,
          branchId: job.committed_branch_id,
          revisionId: job.committed_revision_id,
        };
      this.editable(job, input.expectedVersion);
      const corrections = job.corrections as ImportCorrections;
      if (
        !input.confirm ||
        !corrections.blocks ||
        job.result.issues.some((i) => i.required && !corrections.reviewedIssues.includes(i.id)) ||
        (job.result.unsupported.length && !corrections.unsupportedConfirmed)
      )
        throw new IdentityError(409, 'IMPORT_REVIEW_REQUIRED');
      const root = randomUUID(),
        original = new Map(job.result.blocks.map((b) => [b.id, b])),
        changed = new Map(corrections.blocks.map((b) => [b.id, b]));
      try {
        validateImportTree(
          corrections.order.map((blockId) => ({
            ...original.get(blockId)!,
            ...changed.get(blockId)!,
          })),
        );
      } catch {
        throw new IdentityError(422, 'IMPORT_TYPED_TREE_INVALID');
      }
      const nodes: SnapshotNode[] = [
        {
          id: root,
          parentId: null,
          kind: 'root',
          position: 0,
          data: {
            importId: id,
            originalHash: job.original_hash,
            parserVersion: job.result.parserVersion,
          },
        },
      ];
      for (const [position, blockId] of corrections.order.entries()) {
        const b = original.get(blockId)!,
          v = changed.get(blockId)!;
        nodes.push({
          id: b.id,
          parentId: b.parentId ?? root,
          kind: 'scene',
          position,
          data: {
            type: v.type,
            source: b.source,
            confidence: b.confidence,
            extensions: b.extensions,
            entityId: v.entityId,
          },
          text: v.text,
        });
      }
      try {
        validateSnapshot(nodes);
      } catch {
        throw new IdentityError(422, 'IMPORT_TREE_INVALID');
      }
      const scope = await this.works.repository.create(
        c,
        actor.organizationId,
        projectId,
        job.title,
      );
      const revision = await this.works.repository.snapshot(c, scope, null, nodes);
      await c.query(
        "UPDATE import_jobs SET status='committed',version=version+1,committed_work_id=$2,committed_branch_id=$3,committed_revision_id=$4 WHERE id=$1",
        [id, scope.workId, scope.branchId, revision.id],
      );
      return { workId: scope.workId, branchId: scope.branchId, revisionId: revision.id };
    });
  }
}
