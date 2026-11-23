import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  normalizeCreativeInput,
  validateCreativeOutput,
  creativeMarkdown,
  creativeOutputSchema,
  creativeWireInput,
  type NativeOperation,
  type CreativeInput,
  type CreativeFormat,
  type SnapshotNode,
  type CreativeGenerationInput,
  type Refinement,
} from '@vega/domain';
import type { PoolClient, WorkScope } from '@vega/persistence';
import { Works } from '../../works/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { AiCredentials } from '../credentials/service.js';
import { CreativeProviderError, type CreativeProvider } from './provider.js';
import { CreativeMemory } from './memory.js';
import { CreativeRefinements } from './refinements.js';
import { NativeRefinements } from '../native/service.js';
import { NativeAdapters } from '../native/adapters.js';
import type { Rights } from '../../rights/service.js';

export const creativeDailyLimit = 200000;
export interface ArtifactRef extends WorkScope {
  format: CreativeFormat;
  title: string;
  revisionId: string;
}
interface CreativeRequest {
  id: string;
  organization_id: string;
  project_id: string;
  state: string;
  input: CreativeInput;
  generation_input: CreativeGenerationInput | null;
  operation: Refinement | null;
  native_operation: NativeOperation | null;
  input_hash: string;
  reserved_tokens: number;
  input_tokens: number;
  output_tokens: number;
  max_output_tokens: number;
  received_output: unknown;
  artifact_refs: ArtifactRef[];
  error_code: string | null;
  created_at: Date;
  updated_at: Date;
}
export class CreativeStudio {
  private readonly running = new Map<string, Promise<void>>();
  readonly memory: CreativeMemory;
  readonly refinements: CreativeRefinements;
  readonly native: NativeRefinements;
  constructor(
    readonly works: Works,
    readonly credentials: AiCredentials,
    private readonly providerFactory?: (key: string) => CreativeProvider,
    rights?: Rights,
  ) {
    this.memory = new CreativeMemory(works);
    this.refinements = new CreativeRefinements(this);
    this.native = new NativeRefinements(this, new NativeAdapters(works, rights));
  }
  private async quotaIn(c: PoolClient, actor: Actor) {
    const row = (
      await c.query<{ used: number; reserved: number }>(
        "SELECT coalesce(sum(input_tokens+output_tokens) FILTER(WHERE usage_day=(clock_timestamp() AT TIME ZONE 'UTC')::date),0)::int AS used,coalesce(sum(reserved_tokens),0)::int AS reserved FROM creative_requests WHERE organization_id=$1",
        [actor.organizationId],
      )
    ).rows[0]!;
    return {
      limit: creativeDailyLimit,
      used: row.used,
      reserved: row.reserved,
      remaining: Math.max(0, creativeDailyLimit - row.used - row.reserved),
      reset: '00:00 UTC',
    };
  }
  private async quotaLock(c: PoolClient, actor: Actor) {
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,97))', [actor.organizationId]);
  }
  private async load(c: PoolClient, actor: Actor, projectId: string, id: string, write = false) {
    await this.works.projects.load(c, actor, projectId, write ? 'works.write' : 'works.read');
    const row = (
      await c.query<CreativeRequest>(
        'SELECT * FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [actor.organizationId, projectId, id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'CREATIVE_REQUEST_NOT_FOUND');
    return row;
  }
  info(actor: Actor, projectId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.read');
      const key = (
        await c.query<{ configured: boolean }>(
          "SELECT encrypted_key IS NOT NULL AS configured FROM ai_credentials WHERE organization_id=$1 AND provider='openai'",
          [actor.organizationId],
        )
      ).rows[0];
      const items = (
        await c.query(
          "SELECT id,state,input->>'topic' AS topic,input->'formats' AS formats,created_at,error_code,input_tokens,output_tokens FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND operation IS NULL AND native_operation IS NULL ORDER BY created_at DESC LIMIT 30",
          [actor.organizationId, projectId],
        )
      ).rows;
      return {
        enabled: !!this.providerFactory,
        configured: key?.configured ?? false,
        model: 'gpt-6.1-sol',
        quota: await this.quotaIn(c, actor),
        dailyLimitEnabled: !this.works.projects.identity.config.localWorkspace,
        items,
      };
    });
  }
  async start(
    actor: Actor,
    projectId: string,
    requestKey: string,
    value: unknown,
    operation?: Refinement,
    native?: NativeOperation,
  ) {
    if (!this.providerFactory) throw new IdentityError(503, 'CREATIVE_PROVIDER_DISABLED');
    if (!/^[0-9a-f-]{36}$/i.test(requestKey))
      throw new IdentityError(422, 'CREATIVE_REQUEST_KEY_INVALID');
    let input: CreativeInput;
    try {
      input = normalizeCreativeInput(value);
    } catch {
      throw new IdentityError(422, 'CREATIVE_INPUT_INVALID');
    }
    // This upper bound holds capacity before even counting. Exact input counting adjusts it before generation.
    const maxOutput = Math.min(18000, 5000 + (input.formats.length - 1) * 3000);
    const hash = contentHash(
      canonicalJson(
        JSON.parse(
          JSON.stringify(native ? { input, native } : operation ? { input, operation } : input),
        ),
      ),
    );
    await this.credentials.loadForGeneration(actor, projectId);
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write');
        await this.works.projects.load(c, actor, projectId, 'ai.run');
        await this.quotaLock(c, actor);
        const old = (
          await c.query<CreativeRequest>(
            'SELECT * FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND request_key=$3',
            [actor.organizationId, projectId, requestKey],
          )
        ).rows[0];
        if (old) {
          if (old.input_hash !== hash) throw new IdentityError(409, 'CREATIVE_REQUEST_KEY_REUSED');
          return { id: old.id, state: old.state };
        }
        const context = await this.memory.context(c, actor, projectId, input);
        if (operation) {
          context.refinement = await this.refinements.prepare(
            c,
            actor,
            projectId,
            input,
            operation,
          );
          const { hash: _hash, ...data } = context;
          void _hash;
          context.hash = contentHash(canonicalJson(JSON.parse(JSON.stringify(data))));
        }
        if (native) {
          context.native = await this.native.prepare(c, actor, projectId, native);
          const { hash: _hash, ...data } = context;
          void _hash;
          context.hash = contentHash(canonicalJson(data));
        }
        const generationInput: CreativeGenerationInput = { ...input, context };
        const dailyLimitEnabled = !this.works.projects.identity.config.localWorkspace;
        const reserve = dailyLimitEnabled
          ? Buffer.byteLength(
              JSON.stringify(creativeWireInput(generationInput)) +
                JSON.stringify(creativeOutputSchema),
              'utf8',
            ) +
            16384 +
            maxOutput
          : 0;
        if (input.serial && !operation) {
          const duplicate = await c.query(
            "SELECT 1 FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND input->'serial'->>'seriesId'=$3 AND input->'serial'->>'branch'=$4 AND input->'serial'->>'season'=$5 AND input->'serial'->>'episode'=$6 AND operation IS NULL AND state<>'failed'",
            [
              actor.organizationId,
              projectId,
              input.serial.seriesId,
              input.serial.branch,
              String(input.serial.season),
              String(input.serial.episode),
            ],
          );
          if (duplicate.rowCount) throw new IdentityError(409, 'SERIAL_EPISODE_EXISTS');
        }
        if (dailyLimitEnabled && (await this.quotaIn(c, actor)).remaining < reserve)
          throw new IdentityError(409, 'CREATIVE_DAILY_LIMIT');
        const id = randomUUID();
        await c.query(
          "INSERT INTO creative_requests(id,organization_id,project_id,created_by,request_key,input_hash,input,state,reserved_tokens,model,max_output_tokens,generation_input,operation,native_operation) VALUES($1,$2,$3,$4,$5,$6,$7,'queued',$8,'gpt-6.1-sol',$9,$10,$11,$12)",
          [
            id,
            actor.organizationId,
            projectId,
            actor.userId,
            requestKey,
            hash,
            JSON.stringify(input),
            reserve,
            maxOutput,
            JSON.stringify(generationInput),
            operation ? JSON.stringify(operation) : null,
            native ? JSON.stringify({ ...native, familyKey: context.native!.familyKey }) : null,
          ],
        );
        return { id, state: 'queued' };
      },
    );
  }
  /** At most one execution per persisted request. Network failures never cause automatic paid retries. */
  dispatch(actor: Actor, projectId: string, id: string): void {
    if (this.running.has(id)) return;
    const work = this.execute(actor, projectId, id)
      .catch(() => {
        /* status stays durable, no payload logging */
      })
      .finally(() => {
        this.running.delete(id);
      });
    this.running.set(id, work);
  }
  async settle() {
    await Promise.allSettled([...this.running.values()]);
  }
  async resume(actor: Actor, projectId: string, id: string) {
    await this.works.projects.run(actor, async (c) => {
      await this.works.projects.loadActive(c, actor, projectId, 'ai.run');
      const row = await this.load(c, actor, projectId, id, true);
      if (this.running.has(id)) return;
      const age = Date.now() - row.updated_at.getTime();
      if (age > 180000 && row.state === 'counting')
        await c.query(
          "UPDATE creative_requests SET state='queued',updated_at=clock_timestamp() WHERE id=$1 AND organization_id=$2 AND state='counting'",
          [id, actor.organizationId],
        );
      if (age > 660000 && row.state === 'sending')
        await c.query(
          "UPDATE creative_requests SET state='unknown',error_code='CREATIVE_EXTERNAL_RESULT_UNKNOWN',updated_at=clock_timestamp() WHERE id=$1 AND organization_id=$2 AND state='sending'",
          [id, actor.organizationId],
        );
    });
    this.dispatch(actor, projectId, id);
    return this.get(actor, projectId, id);
  }
  async execute(actor: Actor, projectId: string, id: string) {
    let stage = 'before_send';
    let owned = false;
    try {
      const row = await this.works.projects.uow.atomic(
        { organizationId: actor.organizationId, actorId: actor.userId },
        async (c) => {
          const request = await this.load(c, actor, projectId, id, true);
          await this.works.projects.loadActive(c, actor, projectId, 'ai.run');
          if (request.native_operation)
            await this.native.adapters.read(c, actor, projectId, request.native_operation.ref);
          if (request.state === 'received') return request;
          const claimed = await c.query(
            "UPDATE creative_requests SET state='counting',updated_at=clock_timestamp() WHERE id=$1 AND organization_id=$2 AND state='queued' RETURNING id",
            [id, actor.organizationId],
          );
          return claimed.rowCount ? request : null;
        },
      );
      if (!row) return;
      owned = true;
      if (row.state === 'received') {
        stage = 'received';
        await this.finish(actor, projectId, id);
        return;
      }
      if (!this.providerFactory) throw new IdentityError(503, 'CREATIVE_PROVIDER_DISABLED');
      const provider = this.providerFactory(
        await this.credentials.loadForGeneration(actor, projectId),
      );
      const providerInput = creativeWireInput(row.generation_input ?? row.input);
      const dailyLimitEnabled = !this.works.projects.identity.config.localWorkspace;
      const count = dailyLimitEnabled ? await provider.count(providerInput) : 0;
      if (dailyLimitEnabled && (!Number.isSafeInteger(count) || count < 1))
        throw new CreativeProviderError('OPENAI_TOKEN_COUNT_INVALID');
      await this.works.projects.run(actor, async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'ai.run');
        await this.works.projects.load(c, actor, projectId, 'works.write');
        await this.quotaLock(c, actor);
        const request = await this.load(c, actor, projectId, id, true);
        const needed = dailyLimitEnabled ? count + row.max_output_tokens : 0;
        if (
          dailyLimitEnabled &&
          needed > (await this.quotaIn(c, actor)).remaining + request.reserved_tokens
        )
          throw new IdentityError(409, 'CREATIVE_DAILY_LIMIT');
        await c.query(
          "UPDATE creative_requests SET reserved_tokens=$3,state='sending',updated_at=clock_timestamp() WHERE id=$1 AND organization_id=$2 AND state='counting'",
          [id, actor.organizationId, needed],
        );
      });
      stage = 'sending';
      const result = await provider.generate(providerInput, row.max_output_tokens, id);
      if (
        !Number.isSafeInteger(result.inputTokens) ||
        !Number.isSafeInteger(result.outputTokens) ||
        result.inputTokens < 0 ||
        result.outputTokens < 0
      )
        throw new CreativeProviderError('OPENAI_USAGE_UNKNOWN', true);
      await this.works.projects.run(actor, async (c) => {
        await this.quotaLock(c, actor);
        await c.query(
          "UPDATE creative_requests SET state='received',reserved_tokens=0,input_tokens=$3,output_tokens=$4,provider_response_id=$5,received_output=$6,error_code=$7,updated_at=clock_timestamp() WHERE id=$1 AND organization_id=$2 AND state='sending'",
          [
            id,
            actor.organizationId,
            result.inputTokens,
            result.outputTokens,
            result.responseId,
            JSON.stringify(result.output),
            result.complete ? null : 'CREATIVE_OUTPUT_INCOMPLETE',
          ],
        );
      });
      stage = 'received';
      await this.finish(actor, projectId, id);
    } catch (error) {
      if (!owned) throw error;
      const code =
        error instanceof IdentityError || error instanceof CreativeProviderError
          ? error.code
          : 'CREATIVE_GENERATION_FAILED';
      const unknown =
        stage === 'sending' && (!(error instanceof CreativeProviderError) || error.uncertain);
      await this.works.projects.run(actor, async (c) => {
        await this.quotaLock(c, actor);
        // Keep a received checkpoint intact when saving artifacts fails; it can be resumed without paying again.
        if (stage === 'received' && code === 'CREATIVE_GENERATION_FAILED') {
          await c.query(
            "UPDATE creative_requests SET error_code='CREATIVE_SAVE_PENDING' WHERE id=$1 AND organization_id=$2 AND state='received'",
            [id, actor.organizationId],
          );
          return;
        }
        await c.query(
          "UPDATE creative_requests SET state=$3,error_code=$4,reserved_tokens=CASE WHEN $3='unknown' THEN reserved_tokens ELSE 0 END,updated_at=clock_timestamp() WHERE id=$1 AND organization_id=$2 AND state NOT IN ('completed','failed','unknown')",
          [id, actor.organizationId, unknown ? 'unknown' : 'failed', code],
        );
      });
    }
  }
  private finish(actor: Actor, projectId: string, id: string) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write');
        const row = (
          await c.query<CreativeRequest>(
            "SELECT * FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND id=$3 AND state='received' FOR UPDATE",
            [actor.organizationId, projectId, id],
          )
        ).rows[0];
        if (!row) return;
        if (row.error_code === 'CREATIVE_OUTPUT_INCOMPLETE')
          throw new IdentityError(422, 'CREATIVE_OUTPUT_INCOMPLETE');
        let artifacts;
        try {
          artifacts = validateCreativeOutput(row.received_output, row.input.formats);
        } catch {
          throw new IdentityError(422, 'CREATIVE_OUTPUT_INVALID');
        }
        const refs: ArtifactRef[] = [];
        if (row.native_operation) {
          await this.native.receive(c, actor, projectId, id, row.generation_input ?? row.input);
        } else if (row.operation) {
          await this.refinements.receive(
            c,
            actor,
            projectId,
            id,
            row.generation_input ?? row.input,
            row.operation,
            artifacts,
          );
        } else {
          for (const artifact of artifacts) {
            const scope = await this.works.repository.create(
              c,
              actor.organizationId,
              projectId,
              artifact.title,
            );
            const root = randomUUID();
            const nodes: SnapshotNode[] = [
              {
                id: root,
                parentId: null,
                kind: 'root',
                position: 0,
                data: {
                  type: 'creative_artifact',
                  format: artifact.format,
                  locale: row.input.locale,
                  requestId: id,
                  model: 'gpt-6.1-sol',
                  researchStatus: 'not_run',
                  factChecks: artifact.factChecks,
                  assumptions: artifact.assumptions,
                },
              },
              {
                id: randomUUID(),
                parentId: root,
                kind: 'scene',
                position: 0,
                data: { type: 'action' },
                text: creativeMarkdown(artifact),
              },
            ];
            const revision = await this.works.repository.snapshot(c, scope, null, nodes);
            refs.push({
              ...scope,
              format: artifact.format,
              title: artifact.title,
              revisionId: revision.id,
            });
          }
        }
        await c.query(
          "UPDATE creative_requests SET state='completed',artifact_refs=$3,received_output=NULL,error_code=NULL,updated_at=clock_timestamp() WHERE id=$1 AND organization_id=$2",
          [id, actor.organizationId, JSON.stringify(refs)],
        );
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const row = await this.load(c, actor, projectId, id);
        if (row.native_operation)
          await this.native.adapters.read(c, actor, projectId, row.native_operation.ref);
        if (row.operation)
          await this.refinements.scope(
            c,
            actor,
            projectId,
            row.operation.requestId,
            row.operation.workId,
          );
        const artifacts = [];
        for (const ref of row.artifact_refs) {
          await this.works.authorize(c, actor, ref);
          const branch = (
            await c.query<{ head_revision_id: string }>(
              'SELECT head_revision_id FROM work_branches WHERE organization_id=$1 AND id=$2',
              [actor.organizationId, ref.branchId],
            )
          ).rows[0]!;
          const revision = await this.works.read(c, ref, branch.head_revision_id);
          const work = await this.works.lockWork(c, ref);
          const contextId = revision.nodes.find((n) => n.kind === 'root')?.data.contextRequestId;
          const latest = (
            await c.query<{ input: CreativeInput; generation_input: CreativeGenerationInput }>(
              "SELECT r.input,r.generation_input FROM creative_refinements f JOIN creative_requests r ON r.id=f.id WHERE f.organization_id=$1 AND f.project_id=$2 AND f.request_id=$3 AND f.work_id=$4 AND f.state='accepted' AND (f.id=$5::uuid OR ($5::uuid IS NULL AND f.result_revision=$6)) LIMIT 1",
              [
                actor.organizationId,
                projectId,
                id,
                ref.workId,
                typeof contextId === 'string' ? contextId : null,
                revision.id,
              ],
            )
          ).rows[0];
          const effectiveInput = latest?.input ?? row.input;
          const savedContext = latest?.generation_input?.context ?? row.generation_input?.context;
          let contextStale = false;
          let contextReviewed = false;
          if (savedContext) {
            try {
              const currentFacts = (
                await this.memory.context(c, actor, projectId, effectiveInput)
              ).entries.filter((e) => e.payload.kind !== 'lesson');
              const currentContextHash = contentHash(canonicalJson(currentFacts));
              contextStale =
                canonicalJson(currentFacts) !==
                canonicalJson(savedContext.entries.filter((e) => e.payload.kind !== 'lesson'));
              if (contextStale)
                contextReviewed = !!(
                  await c.query(
                    'SELECT 1 FROM creative_context_reviews WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND revision_id=$4 AND context_hash=$5',
                    [actor.organizationId, projectId, ref.workId, revision.id, currentContextHash],
                  )
                ).rowCount;
            } catch (error) {
              if (error instanceof IdentityError && [409, 422].includes(error.status))
                contextStale = true;
              else throw error;
            }
          }
          artifacts.push({
            ...ref,
            revisionId: revision.id,
            text: revision.nodes
              .filter((n) => n.kind !== 'root')
              .sort((a, b) => a.position - b.position)
              .map((n) => n.text ?? '')
              .join('\n\n'),
            sourceNodeId: revision.nodes.find((n) => n.kind !== 'root')?.id,
            workState: work.state,
            workVersion: work.version,
            hash: revision.hash,
            brief: effectiveInput,
            contextStale,
            context: savedContext,
            contextReviewed,
          });
        }
        return {
          id: row.id,
          state: row.state,
          input: row.input,
          errorCode: row.error_code,
          inputTokens: row.input_tokens,
          outputTokens: row.output_tokens,
          updatedAt: row.updated_at,
          artifacts,
          context: row.generation_input?.context ?? null,
          operation: row.operation,
          contextStale: artifacts.some((a) => a.contextStale),
        };
      },
    );
  }
  save(
    actor: Actor,
    projectId: string,
    id: string,
    workId: string,
    expectedRevision: string,
    text: string,
  ) {
    if (typeof text !== 'string' || !text.trim() || text.length > 300000)
      throw new IdentityError(422, 'CREATIVE_TEXT_INVALID');
    return this.works.projects.run(actor, async (c) => {
      const row = await this.load(c, actor, projectId, id, true);
      const ref = row.artifact_refs.find((a) => a.workId === workId);
      if (!ref) throw new IdentityError(404, 'WORK_NOT_FOUND');
      await this.works.authorize(c, actor, ref, true);
      const work = await this.works.lockWork(c, ref);
      if (!['working', 'editing'].includes(work.state))
        throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
      if (
        (
          await c.query(
            'SELECT 1 FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
            [actor.organizationId, projectId, workId, ref.branchId],
          )
        ).rowCount
      )
        throw new IdentityError(409, 'CREATIVE_COLLAB_EDITOR_REQUIRED');
      const revision = await this.works.read(c, ref, expectedRevision);
      const nodes = structuredClone(revision.nodes);
      const body = nodes.find((n) => n.kind !== 'root');
      if (!body || nodes.length !== 2)
        throw new IdentityError(409, 'CREATIVE_COLLAB_EDITOR_REQUIRED');
      body.text = text;
      try {
        return await this.works.repository.snapshot(c, ref, expectedRevision, nodes);
      } catch (error) {
        if (error instanceof Error && error.message === 'REVISION_HEAD_CONFLICT')
          throw new IdentityError(409, 'CREATIVE_REVISION_CONFLICT');
        throw error;
      }
    });
  }
  async export(actor: Actor, projectId: string, id: string, workId: string) {
    const result = await this.get(actor, projectId, id);
    const artifact = result.artifacts.find((a) => a.workId === workId);
    if (!artifact) throw new IdentityError(404, 'WORK_NOT_FOUND');
    if (artifact.contextStale && !artifact.contextReviewed)
      throw new IdentityError(409, 'CREATIVE_CONTEXT_STALE');
    await this.works.projects.run(actor, (c) =>
      this.works.projects.access.require(
        c,
        this.works.projects.principal(actor),
        'works.export',
        artifact,
      ),
    );
    return {
      filename:
        artifact.format +
        '-' +
        artifact.workId.slice(0, 8) +
        '-' +
        artifact.revisionId.slice(0, 8) +
        '.md',
      text: artifact.text,
    };
  }
}
