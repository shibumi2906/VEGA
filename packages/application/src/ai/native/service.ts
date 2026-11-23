import {
  canonicalJson,
  contentHash,
  nativeFields,
  nativeInput,
  patchNative,
  type NativeOperation,
  type NativeRef,
  type NativeContext,
  type NativePreferences,
  type CreativeArtifact,
  type CreativeGenerationInput,
  type CreativeInput,
} from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import type { CreativeStudio } from '../creative/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { NativeAdapters } from './adapters.js';

interface Proposal {
  id: string;
  family_key: string;
  source_ref: NativeRef;
  before_id: string;
  before_hash: string;
  before_document: unknown;
  after_document: unknown;
  paths: string[];
  feedback: string;
  state: 'proposed' | 'accepted' | 'rejected';
  result_ref: NativeRef | null;
  warnings: { factChecks: unknown[]; assumptions: string[] };
}
export class NativeRefinements {
  constructor(
    readonly studio: CreativeStudio,
    readonly adapters: NativeAdapters,
  ) {}
  private atomic<T>(actor: Actor, work: (c: PoolClient) => Promise<T>) {
    return this.studio.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      work,
    );
  }
  async prepare(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    op: NativeOperation,
  ): Promise<NativeContext> {
    const source = await this.adapters.read(c, actor, projectId, op.ref);
    await this.adapters.writable(c, actor, projectId, source);
    if (source.hash !== op.expectedHash) throw new IdentityError(409, 'NATIVE_VERSION_CONFLICT');
    if (
      typeof op.feedback !== 'string' ||
      !op.feedback.trim() ||
      op.feedback.length > 4000 ||
      !Array.isArray(op.paths) ||
      !op.paths.length ||
      op.paths.length > 60 ||
      new Set(op.paths).size !== op.paths.length
    )
      throw new IdentityError(422, 'NATIVE_SELECTION_INVALID');
    const fields = nativeFields(op.ref.kind, source.document).filter((f) =>
      op.paths.includes(f.path),
    );
    if (fields.length !== op.paths.length || fields.reduce((n, f) => n + f.text.length, 0) > 50000)
      throw new IdentityError(422, 'NATIVE_SELECTION_INVALID');
    return {
      ref: op.ref,
      familyKey: source.familyKey,
      hash: source.hash,
      document: source.document,
      fields,
      feedback: op.feedback.trim(),
    };
  }
  async receive(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    id: string,
    input: CreativeGenerationInput,
  ) {
    const ctx = input.context?.native;
    if (!ctx) throw new IdentityError(422, 'NATIVE_CONTEXT_INVALID');
    const request = (
      await c.query<{ received_output: { artifacts: CreativeArtifact[] } }>(
        'SELECT received_output FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [actor.organizationId, projectId, id],
      )
    ).rows[0]!;
    const a = request.received_output.artifacts[0]!;
    let after: unknown;
    try {
      after = patchNative(
        ctx.ref.kind,
        ctx.document,
        a.sections.map((s) => ({ path: s.heading, text: s.body })),
        ctx.fields.map((f) => f.path),
      );
    } catch {
      throw new IdentityError(422, 'NATIVE_PATCH_INVALID');
    }
    await this.adapters.validate(c, actor, projectId, ctx.ref, after);
    await c.query(
      'INSERT INTO native_refinements(id,organization_id,project_id,family_key,source_ref,before_id,before_hash,before_document,after_document,paths,feedback,created_by,warnings) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT(id) DO NOTHING',
      [
        id,
        actor.organizationId,
        projectId,
        ctx.familyKey,
        JSON.stringify(ctx.ref),
        ctx.ref.id,
        ctx.hash,
        JSON.stringify(ctx.document),
        JSON.stringify(after),
        JSON.stringify(ctx.fields.map((f) => f.path)),
        ctx.feedback,
        actor.userId,
        JSON.stringify({ factChecks: a.factChecks, assumptions: a.assumptions }),
      ],
    );
  }
  source(actor: Actor, projectId: string, ref: NativeRef) {
    return this.atomic(actor, async (c) => {
      const s = await this.adapters.read(c, actor, projectId, ref);
      const masked = patchForFingerprint(ref, s.document);
      return {
        ref: s.ref,
        hash: s.hash,
        headId: s.headId,
        headHash: s.headHash,
        version: s.version,
        workState: s.workState,
        document: s.document,
        structureHash: contentHash(canonicalJson(masked)),
        fields: this.adapters.fields(s),
      };
    });
  }
  propose(
    actor: Actor,
    projectId: string,
    body: { requestKey: string; operation: NativeOperation; preferences: NativePreferences },
  ) {
    return this.studio.start(
      actor,
      projectId,
      body.requestKey,
      nativeInput(body.operation.ref.kind, body.operation.feedback, body.preferences),
      undefined,
      body.operation,
    );
  }
  history(actor: Actor, projectId: string, ref: NativeRef) {
    return this.atomic(actor, async (c) => {
      const s = await this.adapters.read(c, actor, projectId, ref);
      const rows = (
        await c.query<Proposal>(
          'SELECT * FROM native_refinements WHERE organization_id=$1 AND project_id=$2 AND family_key=$3 ORDER BY created_at DESC LIMIT 100',
          [actor.organizationId, projectId, s.familyKey],
        )
      ).rows;
      const proposals = [];
      const authorized = new Set([JSON.stringify(s.ref)]);
      for (const p of rows) {
        // Recheck historical references as well: a new grant denial must hide old proposals.
        const sourceKey = JSON.stringify(p.source_ref);
        if (!authorized.has(sourceKey)) {
          await this.adapters.read(c, actor, projectId, p.source_ref);
          authorized.add(sourceKey);
        }
        const before = new Map(nativeFields(ref.kind, p.before_document).map((f) => [f.path, f]));
        const after = new Map(
          nativeFields(ref.kind, p.after_document).map((f) => [f.path, f.text]),
        );
        proposals.push({
          id: p.id,
          state: p.state,
          feedback: p.feedback,
          resultRef: p.result_ref,
          stale: p.before_hash !== s.headHash || p.before_id !== s.headId,
          warnings: p.warnings,
          changes: p.paths.map((path) => ({
            label: before.get(path)?.label ?? path,
            before: before.get(path)?.text ?? '',
            after: after.get(path) ?? '',
          })),
        });
      }
      const requests = (
        await c.query(
          "SELECT id,state,error_code,input FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND native_operation->>'familyKey'=$3 ORDER BY created_at DESC LIMIT 100",
          [actor.organizationId, projectId, s.familyKey],
        )
      ).rows;
      return {
        proposals,
        requests,
        versions: await this.adapters.versions(c, actor, projectId, s),
      };
    });
  }
  decide(
    actor: Actor,
    projectId: string,
    proposalId: string,
    decision: 'accepted' | 'rejected',
    lockToken?: string,
  ) {
    return this.atomic(actor, async (c) => {
      await this.studio.works.projects.loadActive(c, actor, projectId, 'works.write');
      const p = (
        await c.query<Proposal>(
          'SELECT * FROM native_refinements WHERE organization_id=$1 AND project_id=$2 AND id=$3 FOR UPDATE',
          [actor.organizationId, projectId, proposalId],
        )
      ).rows[0];
      if (!p) throw new IdentityError(404, 'NATIVE_PROPOSAL_NOT_FOUND');
      const source = await this.adapters.read(c, actor, projectId, p.source_ref);
      if (p.source_ref.workId)
        await this.studio.works.authorize(
          c,
          actor,
          this.adapters.scope(actor, projectId, p.source_ref),
          true,
        );
      if (p.state === decision) return { ref: p.result_ref };
      if (p.state !== 'proposed') throw new IdentityError(409, 'REFINEMENT_ALREADY_DECIDED');
      let result: NativeRef | null = null;
      if (decision === 'accepted') {
        if (source.headHash !== p.before_hash || source.headId !== p.before_id)
          throw new IdentityError(409, 'NATIVE_VERSION_CONFLICT');
        const r = (
          await c.query<{ input: CreativeInput; generation_input: CreativeGenerationInput }>(
            'SELECT input,generation_input FROM creative_requests WHERE id=$1 AND organization_id=$2 AND project_id=$3',
            [proposalId, actor.organizationId, projectId],
          )
        ).rows[0]!;
        const context = await this.studio.memory.context(c, actor, projectId, r.input);
        if (
          canonicalJson(context.entries) !==
          canonicalJson(r.generation_input.context?.entries ?? [])
        )
          throw new IdentityError(409, 'CREATIVE_CONTEXT_STALE');
        result = await this.adapters.persist(
          c,
          actor,
          projectId,
          source,
          p.after_document,
          lockToken,
        );
      }
      await c.query('UPDATE native_refinements SET state=$2,result_ref=$3 WHERE id=$1', [
        proposalId,
        decision,
        result ? JSON.stringify(result) : null,
      ]);
      return { ref: result };
    });
  }
  restore(
    actor: Actor,
    projectId: string,
    ref: NativeRef,
    expectedHash: string,
    expectedHead: string,
    lockToken?: string,
  ) {
    return this.atomic(actor, async (c) => {
      await this.studio.works.projects.loadActive(c, actor, projectId, 'works.write');
      const old = await this.adapters.read(c, actor, projectId, ref);
      const current = await this.adapters.read(c, actor, projectId, { ...ref, id: old.headId });
      if (current.hash !== expectedHash || current.ref.id !== expectedHead)
        throw new IdentityError(409, 'NATIVE_VERSION_CONFLICT');
      return {
        ref: await this.adapters.persist(c, actor, projectId, current, old.document, lockToken),
      };
    });
  }
  draft(actor: Actor, projectId: string, ref: NativeRef, expectedHash: string) {
    return this.atomic(actor, async (c) => {
      const source = await this.adapters.read(c, actor, projectId, ref);
      if (
        !['book', 'screenplay'].includes(ref.kind) ||
        source.headId !== ref.id ||
        source.hash !== expectedHash
      )
        throw new IdentityError(409, 'NATIVE_VERSION_CONFLICT');
      const result = await this.studio.works.lifecycle(
        actor,
        this.adapters.scope(actor, projectId, ref),
        {
          to: 'working',
          expectedVersion: source.workVersion!,
          revisionId: ref.id,
          hash: source.hash,
          reason: 'Доработка структурированного документа',
        },
      );
      return { ref: { ...ref, id: result.revisionId } };
    });
  }
}
function patchForFingerprint(ref: NativeRef, document: unknown) {
  const next = structuredClone(document);
  for (const f of nativeFields(ref.kind, document)) {
    const parts = f.path.slice(1).split('/');
    let at = next as Record<string, unknown>;
    for (const key of parts.slice(0, -1)) at = at[key] as Record<string, unknown>;
    at[parts.at(-1)!] = '';
  }
  return next;
}
