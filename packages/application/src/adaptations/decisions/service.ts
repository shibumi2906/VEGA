import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  refKey,
  validateBook,
  type SnapshotNode,
  type VersionRef,
  type FactInput,
} from '@vega/domain';
import { ImpactAnalysis } from '../impact/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { EditorialTasks } from '../../operations/tasks/service.js';
import { Canon } from '../../canon/service.js';
import { Continuity } from '../../canon/continuity.js';
import { CanonSnapshots } from '../../canon/snapshots.js';

export interface ImpactChoice {
  ref: VersionRef;
  action: 'update' | 'keep_exception' | 'review' | 'task';
  reason: string;
  text?: string;
}
export interface ImpactDecisionInput {
  key: string;
  choices: ImpactChoice[];
  canon?: { source: Extract<VersionRef, { kind: 'revision' }>; fact: FactInput };
}
function textTarget(nodes: SnapshotNode[], id: string) {
  const selected = nodes.find((n) => n.id === id);
  if (!selected) throw new IdentityError(422, 'IMPACT_NODE_NOT_FOUND');
  if (selected.data.type !== 'chapter') return selected;
  const children = new Map<string, SnapshotNode[]>();
  for (const node of nodes)
    if (node.parentId) children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]);
  const next = (id: string) =>
    [...(children.get(id) ?? [])].sort((a, b) => b.position - a.position);
  const pending = next(id);
  while (pending.length) {
    const node = pending.pop()!;
    if (node.data.type === 'paragraph') return node;
    pending.push(...next(node.id));
  }
  throw new IdentityError(422, 'IMPACT_CHAPTER_PROSE_REQUIRED');
}
/** Manual selective proposals are free; no provider call or automatic approval. */
export class ImpactDecisions {
  constructor(readonly impact: ImpactAnalysis) {}
  get works() {
    return this.impact.mappings.adaptations.works;
  }
  async preview(actor: Actor, projectId: string, reportId: string, input: ImpactDecisionInput) {
    const report = await this.impact.get(actor, projectId, reportId);
    if (
      !input.choices?.length ||
      input.choices.length > 100 ||
      new Set(input.choices.map((c) => refKey(c.ref))).size !== input.choices.length
    )
      throw new IdentityError(422, 'IMPACT_SELECTION_INVALID');
    for (const choice of input.choices) {
      if (
        !report.consumers.some((c) => refKey(c.ref) === refKey(choice.ref)) ||
        !['update', 'keep_exception', 'review', 'task'].includes(choice.action) ||
        !choice.reason?.trim() ||
        choice.reason.length > 1000 ||
        (choice.action === 'update' &&
          (choice.ref.kind !== 'revision' ||
            typeof choice.text !== 'string' ||
            choice.text.length > 1000000))
      )
        throw new IdentityError(422, 'IMPACT_CHOICE_INVALID');
    }
    const updates: {
      ref: Extract<VersionRef, { kind: 'revision' }>;
      targetNodeId: string;
      before: string;
      after: string;
      mode: 'text' | 'chapter_first_prose_block';
    }[] = [];
    for (const choice of input.choices) {
      if (choice.action !== 'update' || choice.ref.kind !== 'revision') continue;
      const ref = choice.ref,
        revision = await this.works.revision(
          actor,
          { organizationId: actor.organizationId, ...ref },
          ref.revisionId,
        ),
        target = textTarget(revision.nodes, ref.nodeId);
      if (
        updates.some(
          (u) =>
            u.ref.workId === ref.workId &&
            u.ref.revisionId === ref.revisionId &&
            u.targetNodeId === target.id,
        )
      )
        throw new IdentityError(422, 'IMPACT_UPDATE_TARGET_CONFLICT');
      updates.push({
        ref,
        targetNodeId: target.id,
        before: target.text ?? '',
        after: choice.text!,
        mode: target.id === ref.nodeId ? 'text' : 'chapter_first_prose_block',
      });
    }
    if (input.canon) {
      if (!input.choices.some((c) => refKey(c.ref) === refKey(input.canon!.source)))
        throw new IdentityError(422, 'CANON_SOURCE_NOT_SELECTED');
      if (input.canon.fact.factId) throw new IdentityError(422, 'NEW_FACT_REQUIRED');
    }
    return {
      reportId,
      choices: input.choices,
      updates,
      cost: { amount: '0', currency: 'USD', provider: 'manual' },
      canonChanged: false,
      requiresApprover: Boolean(input.canon),
      hash: contentHash(canonicalJson({ report: report.hash, input })),
    };
  }
  async decide(
    actor: Actor,
    projectId: string,
    reportId: string,
    input: ImpactDecisionInput,
    previewHash: string,
  ) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        const preview = await this.preview(actor, projectId, reportId, input);
        if (preview.hash !== previewHash) throw new IdentityError(412, 'IMPACT_PREVIEW_STALE');
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,91))', [input.key]);
        const prior = (
          await c.query(
            'SELECT request_hash,result FROM impact_decisions WHERE organization_id=$1 AND project_id=$2 AND request_key=$3',
            [actor.organizationId, projectId, input.key],
          )
        ).rows[0];
        if (prior) {
          if (prior.request_hash !== preview.hash)
            throw new IdentityError(409, 'IMPACT_KEY_REUSED');
          return prior.result;
        }
        const proposals = [],
          tasks = [];
        const groups = new Map<string, ImpactChoice[]>();
        for (const choice of input.choices) {
          if (choice.ref.kind !== 'revision' && choice.action !== 'keep_exception')
            throw new IdentityError(422, 'IMPACT_REVISION_REQUIRED');
          if (choice.ref.kind !== 'revision') continue;
          const ref = choice.ref,
            scope = { organizationId: actor.organizationId, ...ref };
          await this.works.authorize(c, actor, scope, true);
          if (choice.action === 'update') {
            const group = [ref.workId, ref.branchId, ref.revisionId].join(':');
            groups.set(group, [...(groups.get(group) ?? []), choice]);
          }
          if (choice.action === 'task' || choice.action === 'review')
            tasks.push(
              await new EditorialTasks(this.works.projects).create(actor, projectId, {
                title: `${choice.action}: ${choice.reason}`.slice(0, 300),
                ownerId: actor.userId,
                priority: 'normal',
                source: { impactReportId: reportId, workId: ref.workId },
              }),
            );
        }
        for (const choices of groups.values()) {
          const ref = choices[0]!.ref as Extract<VersionRef, { kind: 'revision' }>;
          const scope = { organizationId: actor.organizationId, ...ref };
          const head = (
            await c.query('SELECT head_revision_id FROM work_branches WHERE id=$1 FOR UPDATE', [
              ref.branchId,
            ])
          ).rows[0];
          if (head.head_revision_id !== ref.revisionId)
            throw new IdentityError(412, 'IMPACT_TARGET_STALE');
          const original = await this.works.read(c, scope, ref.revisionId);
          const branchId = randomUUID();
          await c.query(
            'INSERT INTO work_branches(id,organization_id,project_id,work_id,name) VALUES($1,$2,$3,$4,$5)',
            [branchId, actor.organizationId, projectId, ref.workId, `impact-${input.key}`],
          );
          const replacements = new Map(
            choices.map((choice) => [
              textTarget(
                original.nodes,
                (choice.ref as Extract<VersionRef, { kind: 'revision' }>).nodeId,
              ).id,
              choice.text!,
            ]),
          );
          const nodes = original.nodes.map((n) =>
            replacements.has(n.id) ? { ...n, text: replacements.get(n.id)! } : n,
          );
          if (nodes.some((n) => n.kind === 'root' && n.data.type === 'book')) validateBook(nodes);
          const revision = await this.works.repository.snapshot(
            c,
            { ...scope, branchId },
            null,
            nodes,
            [original.id],
          );
          proposals.push({ ...revision, workId: ref.workId, branchId, kind: 'proposed' });
        }
        let canonProposal = null;
        if (input.canon) {
          const source = input.canon.source;
          await this.impact.mappings.adaptations.authorizeRef(c, actor, projectId, source);
          const canon = new Canon(this.works.projects);
          const fact = await canon.fact(actor, projectId, {
            ...input.canon.fact,
            sources: [
              {
                kind: 'revision',
                workId: source.workId,
                id: source.revisionId,
                locator: source.nodeId,
              },
            ],
          });
          const snapshot = await new CanonSnapshots(new Continuity(canon)).create(
            actor,
            projectId,
            input.canon.fact.branchId,
          );
          canonProposal = { fact, snapshot };
        }
        const result = {
          id: randomUUID(),
          proposals,
          tasks,
          canonProposal,
          canonChanged: false,
          choices: input.choices,
        };
        await c.query(
          'INSERT INTO impact_decisions(id,organization_id,project_id,report_id,request_key,request_hash,request,result,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            result.id,
            actor.organizationId,
            projectId,
            reportId,
            input.key,
            preview.hash,
            JSON.stringify(input),
            JSON.stringify(result),
            actor.userId,
          ],
        );
        return result;
      },
    );
  }
}
