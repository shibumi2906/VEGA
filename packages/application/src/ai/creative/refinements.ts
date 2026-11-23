import {
  applyRefinement,
  contentHash,
  normalizeCreativeInput,
  canonicalJson,
  type CreativeInput,
  type Refinement,
  type CreativeArtifact,
  type CreativeGenerationInput,
  type MemoryPayload,
} from '@vega/domain';
import type { PoolClient, WorkScope } from '@vega/persistence';
import { IdentityError, type Actor } from '../../identity/service.js';
import type { CreativeStudio, ArtifactRef } from './service.js';

export interface RefinementRow {
  id: string;
  request_id: string;
  work_id: string;
  branch_id: string;
  base_revision: string;
  before_text: string;
  after_text: string;
  feedback: string;
  state: 'proposed' | 'accepted' | 'rejected';
  result_revision: string | null;
}
export const revisionText = (nodes: { kind: string; position: number; text?: string }[]) =>
  nodes
    .filter((n) => n.kind !== 'root')
    .sort((a, b) => a.position - b.position)
    .map((n) => n.text ?? '')
    .join('\n\n');
export class CreativeRefinements {
  constructor(readonly studio: CreativeStudio) {}
  async prepare(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    input: CreativeInput,
    operation: Refinement,
  ) {
    const p = (
      await c.query<{ artifact_refs: ArtifactRef[]; input: CreativeInput }>(
        "SELECT artifact_refs,input FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND id=$3 AND state='completed'",
        [actor.organizationId, projectId, operation.requestId],
      )
    ).rows[0];
    const ref = p?.artifact_refs.find((a) => a.workId === operation.workId);
    if (!p || !ref) throw new IdentityError(404, 'WORK_NOT_FOUND');
    await this.studio.works.authorize(c, actor, ref, true);
    const work = await this.studio.works.lockWork(c, ref);
    if (!['working', 'editing'].includes(work.state))
      throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
    if (
      (
        await c.query(
          'SELECT 1 FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
          [actor.organizationId, projectId, ref.workId, ref.branchId],
        )
      ).rowCount
    )
      throw new IdentityError(409, 'CREATIVE_COLLAB_EDITOR_REQUIRED');
    const branch = (
      await c.query<{ head_revision_id: string }>(
        'SELECT head_revision_id FROM work_branches WHERE organization_id=$1 AND id=$2',
        [actor.organizationId, ref.branchId],
      )
    ).rows[0];
    if (branch?.head_revision_id !== operation.revisionId)
      throw new IdentityError(409, 'CREATIVE_REVISION_CONFLICT');
    const revision = await this.studio.works.read(c, ref, operation.revisionId);
    if (revision.nodes.length !== 2)
      throw new IdentityError(409, 'CREATIVE_COLLAB_EDITOR_REQUIRED');
    if (!operation.feedback?.trim() || operation.feedback.length > 4000)
      throw new IdentityError(422, 'REFINEMENT_FEEDBACK_REQUIRED');
    if (
      input.formats.length !== 1 ||
      input.formats[0] !== ref.format ||
      canonicalJson(input.serial ?? null) !== canonicalJson(p.input.serial ?? null)
    )
      throw new IdentityError(422, 'REFINEMENT_SCOPE_INVALID');
    const baseText = revisionText(revision.nodes);
    try {
      applyRefinement(baseText, 'selection validation', operation.selection);
    } catch {
      throw new IdentityError(422, 'REFINEMENT_SELECTION_INVALID');
    }
    return { ...operation, baseText };
  }
  async receive(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    id: string,
    input: CreativeGenerationInput,
    operation: Refinement,
    artifacts: CreativeArtifact[],
  ) {
    const base = input.context?.refinement;
    if (!base || artifacts.length !== 1 || artifacts[0]!.sections.length !== 1)
      throw new IdentityError(422, 'REFINEMENT_OUTPUT_INVALID');
    let after: string;
    try {
      after = applyRefinement(base.baseText, artifacts[0]!.sections[0]!.body, operation.selection);
    } catch {
      throw new IdentityError(422, 'REFINEMENT_OUTPUT_INVALID');
    }
    const source = (
      await c.query<{ artifact_refs: ArtifactRef[] }>(
        'SELECT artifact_refs FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [actor.organizationId, projectId, operation.requestId],
      )
    ).rows[0];
    const ref = source?.artifact_refs.find((a) => a.workId === operation.workId);
    if (!ref) throw new IdentityError(404, 'WORK_NOT_FOUND');
    await c.query(
      'INSERT INTO creative_refinements(id,organization_id,project_id,request_id,work_id,branch_id,base_revision,feedback,before_text,after_text) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(id) DO NOTHING',
      [
        id,
        actor.organizationId,
        projectId,
        operation.requestId,
        ref.workId,
        ref.branchId,
        operation.revisionId,
        operation.feedback,
        base.baseText,
        after,
      ],
    );
  }
  async scope(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    id: string,
    workId: string,
    write = false,
  ) {
    const row = (
      await c.query<{ artifact_refs: ArtifactRef[]; input: CreativeInput }>(
        'SELECT artifact_refs,input FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [actor.organizationId, projectId, id],
      )
    ).rows[0];
    const ref = row?.artifact_refs.find((a) => a.workId === workId);
    if (!row || !ref) throw new IdentityError(404, 'WORK_NOT_FOUND');
    await this.studio.works.authorize(c, actor, ref, write);
    return { ref, input: row.input };
  }
  async history(actor: Actor, projectId: string, id: string, workId: string) {
    return this.studio.works.projects.run(actor, async (c) => {
      const { ref } = await this.scope(c, actor, projectId, id, workId);
      const revisions = (
        await c.query<{ id: string; created_at: string }>(
          'SELECT id,created_at FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 ORDER BY created_at DESC,id DESC LIMIT 100',
          [actor.organizationId, projectId, workId, ref.branchId],
        )
      ).rows;
      const history = [];
      for (const r of revisions)
        history.push({
          ...r,
          text: revisionText((await this.studio.works.read(c, ref, r.id)).nodes),
        });
      const proposals = (
        await c.query<RefinementRow>(
          'SELECT * FROM creative_refinements WHERE organization_id=$1 AND project_id=$2 AND request_id=$3 AND work_id=$4 ORDER BY created_at DESC LIMIT 100',
          [actor.organizationId, projectId, id, workId],
        )
      ).rows;
      const requests = (
        await c.query(
          "SELECT id,state,error_code,operation,input FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND operation->>'requestId'=$3 AND operation->>'workId'=$4 ORDER BY created_at DESC LIMIT 100",
          [actor.organizationId, projectId, id, workId],
        )
      ).rows;
      return { revisions: history, proposals, requests };
    });
  }
  async propose(
    actor: Actor,
    projectId: string,
    id: string,
    workId: string,
    body: {
      requestKey: string;
      revisionId: string;
      feedback: string;
      selection?: Refinement['selection'];
      input: unknown;
    },
  ) {
    const input = normalizeCreativeInput(body.input);
    return this.studio.start(actor, projectId, body.requestKey, input, {
      requestId: id,
      workId,
      revisionId: body.revisionId,
      feedback: body.feedback,
      ...(body.selection ? { selection: body.selection } : {}),
    });
  }
  async decide(
    actor: Actor,
    projectId: string,
    id: string,
    workId: string,
    proposalId: string,
    decision: 'accepted' | 'rejected',
  ) {
    return this.studio.works.projects.run(actor, async (c) => {
      const { ref } = await this.scope(c, actor, projectId, id, workId, true);
      const p = (
        await c.query<RefinementRow>(
          'SELECT * FROM creative_refinements WHERE organization_id=$1 AND project_id=$2 AND request_id=$3 AND work_id=$4 AND id=$5 FOR UPDATE',
          [actor.organizationId, projectId, id, workId, proposalId],
        )
      ).rows[0];
      if (!p) throw new IdentityError(404, 'REFINEMENT_NOT_FOUND');
      if (p.state === decision) return { revisionId: p.result_revision };
      if (p.state !== 'proposed') throw new IdentityError(409, 'REFINEMENT_ALREADY_DECIDED');
      let revisionId: string | null = null;
      if (decision === 'accepted') {
        const request = (
          await c.query<{ input: CreativeInput; generation_input: CreativeGenerationInput }>(
            'SELECT input,generation_input FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND id=$3',
            [actor.organizationId, projectId, proposalId],
          )
        ).rows[0]!;
        const context = await this.studio.memory.context(c, actor, projectId, request.input);
        if (
          canonicalJson(context.entries) !==
          canonicalJson(request.generation_input.context?.entries ?? [])
        )
          throw new IdentityError(409, 'CREATIVE_CONTEXT_STALE');
        const saved = await this.replace(
          c,
          actor,
          ref,
          p.base_revision,
          p.after_text,
          undefined,
          proposalId,
        );
        revisionId = saved.id;
        const revision = await this.studio.works.read(c, ref, saved.id);
        const body = revision.nodes.find((n) => n.kind !== 'root')!;
        const payload: MemoryPayload = {
          kind: 'lesson',
          subject: 'Редакторская правка',
          predicate: 'Предлагаемый урок',
          value: p.feedback.slice(0, 3000),
          reason: 'Предложено из принятой доработки. Уточните общее правило перед подтверждением.',
          time: request.input.serial?.storyTime ?? 0,
          mode: 'fact',
          format: request.input.formats[0]!,
          ...(request.input.serial ? { series: request.input.serial } : {}),
          before: p.before_text.slice(0, 4000),
          source: {
            workId,
            revisionId: saved.id,
            nodeId: body.id,
            quote: p.after_text.slice(0, 4000),
          },
        };
        await c.query(
          "INSERT INTO creative_memory(id,organization_id,project_id,status,payload,created_by) VALUES($1,$2,$3,'proposed',$4,$5)",
          [proposalId, actor.organizationId, projectId, JSON.stringify(payload), actor.userId],
        );
        await c.query(
          "INSERT INTO creative_memory_history(organization_id,project_id,memory_id,version,status,payload,actor_id) VALUES($1,$2,$3,1,'proposed',$4,$5)",
          [actor.organizationId, projectId, proposalId, JSON.stringify(payload), actor.userId],
        );
      }
      await c.query('UPDATE creative_refinements SET state=$2,result_revision=$3 WHERE id=$1', [
        proposalId,
        decision,
        revisionId,
      ]);
      return { revisionId };
    });
  }
  async replace(
    c: PoolClient,
    actor: Actor,
    ref: WorkScope,
    expected: string,
    text: string,
    restoreId?: string,
    contextRequestId?: string,
  ) {
    const work = await this.studio.works.lockWork(c, ref);
    if (!['working', 'editing'].includes(work.state))
      throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
    if (
      (
        await c.query(
          'SELECT 1 FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
          [actor.organizationId, ref.projectId, ref.workId, ref.branchId],
        )
      ).rowCount
    )
      throw new IdentityError(409, 'CREATIVE_COLLAB_EDITOR_REQUIRED');
    const source = await this.studio.works.read(c, ref, restoreId ?? expected);
    if (source.nodes.length !== 2) throw new IdentityError(409, 'CREATIVE_COLLAB_EDITOR_REQUIRED');
    const nodes = structuredClone(source.nodes);
    if (contextRequestId)
      nodes.find((n) => n.kind === 'root')!.data.contextRequestId = contextRequestId;
    if (!restoreId) nodes.find((n) => n.kind !== 'root')!.text = text;
    try {
      return await this.studio.works.repository.snapshot(c, ref, expected, nodes, [
        ...new Set([expected, ...(restoreId ? [restoreId] : [])]),
      ]);
    } catch (e) {
      if (e instanceof Error && e.message === 'REVISION_HEAD_CONFLICT')
        throw new IdentityError(409, 'CREATIVE_REVISION_CONFLICT');
      throw e;
    }
  }
  async restore(
    actor: Actor,
    projectId: string,
    id: string,
    workId: string,
    expected: string,
    revisionId: string,
  ) {
    return this.studio.works.projects.run(actor, async (c) => {
      const { ref } = await this.scope(c, actor, projectId, id, workId, true);
      return this.replace(c, actor, ref, expected, '', revisionId);
    });
  }
  async lifecycle(
    actor: Actor,
    projectId: string,
    id: string,
    workId: string,
    input: {
      to: 'working' | 'editing' | 'approved';
      expectedVersion: number;
      revisionId: string;
      hash: string;
      reason: string;
    },
  ) {
    if (input.to === 'approved') {
      const artifact = (await this.studio.get(actor, projectId, id)).artifacts.find(
        (a) => a.workId === workId,
      );
      if (artifact?.contextStale && !artifact.contextReviewed)
        throw new IdentityError(409, 'CREATIVE_CONTEXT_STALE');
    }
    const ref = await this.studio.works.projects.run(
      actor,
      async (c) => (await this.scope(c, actor, projectId, id, workId, true)).ref,
    );
    return this.studio.works.lifecycle(actor, ref, input);
  }
  async reviewContext(
    actor: Actor,
    projectId: string,
    id: string,
    workId: string,
    revisionId: string,
    reason: string,
  ) {
    if (!reason.trim() || reason.length > 1000) throw new IdentityError(422, 'REASON_REQUIRED');
    return this.studio.works.projects.run(actor, async (c) => {
      await this.studio.works.projects.loadActive(c, actor, projectId, 'works.write');
      await this.studio.works.projects.requireApprover(c, actor, projectId);
      const { ref, input } = await this.scope(c, actor, projectId, id, workId, true);
      const branch = (
        await c.query<{ head_revision_id: string }>(
          'SELECT head_revision_id FROM work_branches WHERE organization_id=$1 AND id=$2 FOR UPDATE',
          [actor.organizationId, ref.branchId],
        )
      ).rows[0];
      if (branch?.head_revision_id !== revisionId)
        throw new IdentityError(409, 'CREATIVE_REVISION_CONFLICT');
      const facts = (await this.studio.memory.context(c, actor, projectId, input)).entries.filter(
        (e) => e.payload.kind !== 'lesson',
      );
      const hash = contentHash(canonicalJson(facts));
      await c.query(
        'INSERT INTO creative_context_reviews(organization_id,project_id,work_id,revision_id,context_hash,reviewed_by,reason) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',
        [actor.organizationId, projectId, workId, revisionId, hash, actor.userId, reason.trim()],
      );
      return { revisionId, contextHash: hash };
    });
  }
}
