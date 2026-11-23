import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  rightsBlockers,
  type LicenseTerms,
  type ImageEditSpec,
  type ModelRoute,
} from '@vega/domain';
import type { PoolClient, WorkScope } from '@vega/persistence';
import { AiService } from '../service.js';
import { buildContext } from '../context/manifest.js';
import type { Lease } from '../../operations/jobs/service.js';
import { VisualBibles } from '../../visual/bible.js';
import { ImageEdits } from '../../visual/edits.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { AssetScanner, DockerScanner } from '../../assets/scanner.js';
import { digest } from '../../assets/service.js';
import type { AiCredentials } from '../credentials/service.js';
import {
  GeminiRequestError,
  type GeminiImageProvider,
  type GeminiImageTask,
  type GeminiImageResult,
} from './provider.js';
interface VisualInput {
  key: string;
  sourceVersionId: string | null;
  bibleVersionId: string | null;
  comic?: WorkScope & { revisionId: string; panelIndex: number };
  maskEditId: string | null;
  quoteId: string;
  seed: number;
  gemini?: {
    prompt: string;
    mode: GeminiImageTask['mode'];
    size: GeminiImageTask['size'];
    referenceIds: string[];
  };
}
interface Request {
  input: VisualInput;
  spec: ImageEditSpec;
  route: ModelRoute;
  context: Omit<ReturnType<typeof buildContext>, 'manifest'> & { manifest: unknown };
}
interface Proposal {
  job_id: string;
  project_id: string;
  request: Request;
  reservation_id: string;
  result_version_id: string | null;
  decision: string;
  review: unknown;
  edit_id: string | null;
}
export class VisualGeneration {
  readonly edits: ImageEdits;
  constructor(
    readonly ai: AiService,
    readonly bibles: VisualBibles,
    readonly gemini?: GeminiImageProvider,
    readonly allowedProject = process.env.VEGA_GEMINI_APPROVED_PROJECT,
    readonly geminiCredentials?: AiCredentials,
    readonly geminiFactory?: (key: string) => GeminiImageProvider,
  ) {
    this.edits = new ImageEdits(bibles.rights);
  }
  private async geminiContext(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    input: VisualInput,
    route: ModelRoute,
  ) {
    if (route.model.provider !== 'gemini')
      throw new IdentityError(403, 'GEMINI_PROJECT_NOT_APPROVED');
    if (this.geminiCredentials) await this.geminiCredentials.loadForGeneration(actor, projectId);
    else if (projectId !== this.allowedProject)
      throw new IdentityError(403, 'GEMINI_PROJECT_NOT_APPROVED');
    const options = input.gemini;
    const sourceIds = input.sourceVersionId ? [input.sourceVersionId] : [];
    if (
      !options?.prompt.trim() ||
      options.prompt.length > 3000 ||
      !['generate', 'edit'].includes(options.mode) ||
      !['1K', '2K'].includes(options.size) ||
      input.maskEditId ||
      !Array.isArray(options.referenceIds) ||
      options.referenceIds.length > 2 ||
      new Set([...sourceIds, ...options.referenceIds]).size !==
        options.referenceIds.length + sourceIds.length
    )
      throw new IdentityError(422, 'GEMINI_VISUAL_INPUT_INVALID');
    if (input.comic) {
      if (
        input.comic.projectId !== projectId ||
        input.sourceVersionId ||
        input.bibleVersionId ||
        options.mode !== 'generate' ||
        options.referenceIds.length
      )
        throw new IdentityError(422, 'GEMINI_VISUAL_INPUT_INVALID');
      await this.ai.works.authorize(c, actor, input.comic, true);
      const manifest = { comic: input.comic, options };
      return {
        context: {
          manifest,
          hash: contentHash(canonicalJson(manifest)),
          system: route.prompt.system,
          content: [],
        },
        spec: { schemaVersion: 1, ppi: 300, operations: [] } satisfies ImageEditSpec,
        references: [],
        options,
      };
    }
    if (!input.sourceVersionId || !input.bibleVersionId)
      throw new IdentityError(422, 'GEMINI_VISUAL_INPUT_INVALID');
    const bible = await this.bibles.load(c, actor, projectId, input.bibleVersionId);
    if (
      !bible.approved ||
      (await this.bibles.blockers(c, actor, projectId, bible.document, true)).length
    )
      throw new IdentityError(409, 'VISUAL_AI_RIGHTS_BLOCKED');
    const references = [];
    for (const id of [input.sourceVersionId, ...options.referenceIds]) {
      if (
        !bible.document.boards.some((board) => board.refs.some((ref) => ref.assetVersionId === id))
      )
        throw new IdentityError(409, 'VISUAL_SOURCE_APPROVED_REF_REQUIRED');
      const latest = (
        await c.query<{ id: string; terms: LicenseTerms }>(
          'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (
        !latest ||
        rightsBlockers(latest.terms, {
          territory: '*',
          channel: 'visual',
          ai: true,
          at: new Date().toISOString(),
        }).length
      )
        throw new IdentityError(409, 'VISUAL_AI_RIGHTS_BLOCKED');
      references.push({
        ...(await this.edits.source(c, actor, projectId, id)),
        licenseVersionId: latest.id,
      });
    }
    if (references.reduce((n, ref) => n + ref.bytes.length, 0) > 8 * 1024 * 1024)
      throw new IdentityError(422, 'GEMINI_REFERENCE_SIZE_LIMIT');
    const manifest = {
      bibleId: bible.id,
      bibleHash: bible.canonical_hash,
      references: references.map((ref) => ({
        id: ref.version.id,
        hash: ref.hash,
        licenseVersionId: ref.licenseVersionId,
      })),
      options,
    };
    return {
      context: {
        manifest,
        hash: contentHash(canonicalJson(manifest)),
        system: route.prompt.system,
        content: [],
      },
      spec: { schemaVersion: 1, ppi: 300, operations: [] } satisfies ImageEditSpec,
      references,
      options,
    };
  }
  async context(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    input: VisualInput,
    route: ModelRoute,
  ) {
    if (!input.bibleVersionId || !input.sourceVersionId)
      throw new IdentityError(422, 'VISUAL_APPROVED_REFS_REQUIRED');
    const bible = await this.bibles.load(c, actor, projectId, input.bibleVersionId);
    if (!bible.approved) throw new IdentityError(409, 'VISUAL_APPROVED_REFS_REQUIRED');
    if (
      !bible.document.boards.some((b) =>
        b.refs.some((r) => r.assetVersionId === input.sourceVersionId),
      )
    )
      throw new IdentityError(409, 'VISUAL_SOURCE_APPROVED_REF_REQUIRED');
    if ((await this.bibles.blockers(c, actor, projectId, bible.document, true)).length)
      throw new IdentityError(409, 'VISUAL_AI_RIGHTS_BLOCKED');
    const source = await this.edits.source(c, actor, projectId, input.sourceVersionId);
    let spec: ImageEditSpec = { schemaVersion: 1, ppi: 300, operations: [] };
    if (input.maskEditId) {
      const edit = await this.edits.get(actor, projectId, input.maskEditId);
      if (edit.sourceVersionId !== input.sourceVersionId)
        throw new IdentityError(422, 'VISUAL_MASK_SOURCE_INVALID');
      spec = edit.spec;
    }
    const context = buildContext(
      [
        {
          id: bible.id,
          kind: 'plan',
          version: bible.id,
          hash: bible.canonical_hash,
          text: canonicalJson(bible.document),
          dataClass: 'internal',
          state: 'active',
        },
        {
          id: input.sourceVersionId,
          kind: 'revision',
          version: input.sourceVersionId,
          hash: source.hash,
          text: canonicalJson({
            sourceHash: source.hash,
            maskEditId: input.maskEditId,
            spec,
            seed: input.seed,
          }),
          dataClass: 'internal',
          state: 'active',
        },
      ],
      route,
      await this.ai.policy(c, actor),
    );
    return { context, spec };
  }
  create(actor: Actor, projectId: string, input: VisualInput) {
    if (!Number.isSafeInteger(input.seed) || input.seed < 0 || input.seed > 2147483647)
      throw new IdentityError(422, 'VISUAL_SEED_INVALID');
    return this.ai.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.ai.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.ai.works.projects.load(c, actor, projectId, 'ai.run');
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,99))', [input.key]);
        const hash = contentHash(canonicalJson(input));
        const prior = (
          await c.query(
            'SELECT job_id,request_hash,request FROM visual_proposals WHERE organization_id=$1 AND project_id=$2 AND request_key=$3',
            [actor.organizationId, projectId, input.key],
          )
        ).rows[0];
        if (prior) {
          if (prior.request_hash !== hash) throw new IdentityError(409, 'VISUAL_KEY_REUSED');
          return { id: prior.job_id, fake: prior.request.route.model.fake };
        }
        const reservation = await this.ai.budget.reserveIn(c, actor, projectId, input.quoteId),
          route = reservation.quote.route as ModelRoute;
        if (route.capability !== 'image.variant' || reservation.quote.chunks !== 1)
          throw new IdentityError(422, 'VISUAL_QUOTE_INVALID');
        if (!!input.gemini === route.model.fake)
          throw new IdentityError(422, 'VISUAL_QUOTE_INVALID');
        const { context, spec } = await (route.model.fake
            ? this.context(c, actor, projectId, input, route)
            : this.geminiContext(c, actor, projectId, input, route)),
          request: Request = { input, context, spec, route },
          id = randomUUID();
        await c.query(
          "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'visual.generate',$5,$6)",
          [
            id,
            actor.organizationId,
            projectId,
            actor.userId,
            JSON.stringify({
              items: input.sourceVersionId ? [input.sourceVersionId] : [],
              ...(input.comic ? { comic: input.comic } : {}),
            }),
            contentHash(canonicalJson(request)),
          ],
        );
        await c.query(
          'INSERT INTO visual_proposals(job_id,organization_id,project_id,request_key,request_hash,request,reservation_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            id,
            actor.organizationId,
            projectId,
            input.key,
            hash,
            JSON.stringify(request),
            reservation.id,
          ],
        );
        return { id, fake: route.model.fake };
      },
    );
  }
  async load(c: PoolClient, actor: Actor, id: string, write = false) {
    const job = await this.ai.jobs.load(c, actor, id, write);
    if (job.kind !== 'visual.generate') throw new IdentityError(404, 'VISUAL_PROPOSAL_NOT_FOUND');
    return (
      await c.query<Proposal>(
        'SELECT * FROM visual_proposals WHERE organization_id=$1 AND job_id=$2' +
          (write ? ' FOR UPDATE' : ''),
        [actor.organizationId, id],
      )
    ).rows[0]!;
  }
  async execute(actor: Actor, lease: Lease) {
    const real = await this.ai.works.projects.run(actor, async (c) => {
      await this.ai.jobs.fenced(c, actor, lease);
      return !(await this.load(c, actor, lease.id)).request.route.model.fake;
    });
    if (real) return this.executeGemini(actor, lease);
    return this.ai.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.ai.jobs.fenced(c, actor, lease);
        const p = await this.load(c, actor, lease.id, true),
          current = await this.context(c, actor, p.project_id, p.request.input, p.request.route);
        const sourceVersionId = p.request.input.sourceVersionId;
        if (!sourceVersionId) throw new IdentityError(422, 'VISUAL_APPROVED_REFS_REQUIRED');
        if (current.context.hash !== p.request.context.hash)
          throw new IdentityError(409, 'VISUAL_CONTEXT_STALE');
        const brightness = ((p.request.input.seed % 7) + 1) / 40;
        const spec = {
          ...p.request.spec,
          operations: [
            ...p.request.spec.operations,
            { type: 'color' as const, brightness, saturation: 1 },
          ],
        };
        const output = await this.edits.save(actor, p.project_id, {
          key: lease.id,
          sourceVersionId,
          spec,
        });
        await this.ai.jobs.fenced(c, actor, lease);
        await this.ai.budget.finishIn(c, actor, p.reservation_id, 'settle', '0', lease.id);
        await c.query(
          'UPDATE visual_proposals SET result_version_id=$2,edit_id=$3 WHERE job_id=$1',
          [lease.id, output.resultVersionId, output.id],
        );
        const result = {
          fake: true as const,
          provider: 'local-deterministic-fake',
          contextHash: p.request.context.hash,
          model: p.request.route.model,
          cost: { actualMicros: '0', currency: 'USD' },
          seed: p.request.input.seed,
          seedSupported: true,
          resultVersionId: output.resultVersionId,
          editId: output.id,
          identity: 'unchecked',
          space: 'unchecked',
          style: 'unchecked',
        };
        await c.query(
          'INSERT INTO job_steps(organization_id,job_id,step,input_hash,output_hash,checkpoint,fencing_token) VALUES($1,$2,0,$3,$4,$5,$6)',
          [
            actor.organizationId,
            lease.id,
            p.request.context.hash,
            output.hash,
            JSON.stringify(result),
            lease.token,
          ],
        );
        await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
        await c.query(
          "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify(result)],
        );
        return result;
      },
    );
  }
  private async executeGemini(actor: Actor, lease: Lease) {
    const { projects } = this.ai.works;
    const tx = <T>(work: (c: PoolClient) => Promise<T>) =>
      projects.uow.atomic({ organizationId: actor.organizationId, actorId: actor.userId }, work);
    const prepared = await tx(async (c) => {
      await this.ai.jobs.fenced(c, actor, lease);
      const p = await this.load(c, actor, lease.id, true);
      if (
        (
          await c.query('SELECT 1 FROM provider_requests WHERE job_id=$1 AND simulator=false', [
            lease.id,
          ])
        ).rowCount
      ) {
        await c.query(
          "UPDATE jobs SET state='reconciliation_required',error_class='unknown_external',lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id],
        );
        return null;
      }
      let current;
      let provider;
      try {
        provider =
          this.geminiFactory && this.geminiCredentials
            ? this.geminiFactory(
                await this.geminiCredentials.loadForGeneration(actor, p.project_id),
              )
            : this.gemini;
        if (!provider) throw new IdentityError(409, 'GEMINI_KEY_UNAVAILABLE');
        await projects.loadActive(c, actor, p.project_id, 'works.write');
        const check = await this.geminiContext(
          c,
          actor,
          p.project_id,
          p.request.input,
          p.request.route,
        );
        if (check.context.hash !== p.request.context.hash)
          throw new IdentityError(409, 'VISUAL_CONTEXT_STALE');
        current = check;
      } catch (error) {
        if (!(error instanceof IdentityError)) throw error;
        await this.ai.budget.finishIn(c, actor, p.reservation_id, 'release');
        await c.query(
          "UPDATE jobs SET state='failed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify({ code: error.code, fake: false })],
        );
        return null;
      }
      const id = randomUUID();
      const inserted = await c.query(
        "INSERT INTO provider_requests(id,organization_id,job_id,step,status,simulator) VALUES($1,$2,$3,0,'sent',false) ON CONFLICT DO NOTHING",
        [id, actor.organizationId, lease.id],
      );
      if (!inserted.rowCount) {
        await c.query(
          "UPDATE jobs SET state='reconciliation_required',error_class='unknown_external',lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id],
        );
        return null;
      }
      await this.ai.budget.finishIn(c, actor, p.reservation_id, 'unknown');
      await c.query(
        "UPDATE jobs SET state='waiting_external',lease_until=clock_timestamp()+interval '120 seconds',version=version+1 WHERE id=$1",
        [lease.id],
      );
      return { id, p, current, provider };
    });
    if (!prepared) return { fake: false as const };
    const { id, p, current } = prepared;
    let response: GeminiImageResult | undefined;
    let errorCode = 'GEMINI_OUTCOME_UNKNOWN';
    let knownZero = false;
    try {
      response = await prepared.provider.generate({
        ...current.options,
        references: current.references.map((ref) => ref.bytes),
      });
    } catch (error) {
      if (error instanceof GeminiRequestError) {
        errorCode = error.code;
        knownZero = error.outcome === 'not-billed';
      }
    }
    const charge = response?.estimatedMicros ?? (knownZero ? 0 : undefined);
    const receipt = response
      ? {
          usage: response.usage,
          estimatedMicros: response.estimatedMicros,
          responseId: response.responseId,
          modelVersion: response.modelVersion,
        }
      : { code: errorCode };
    const settle = await tx(async (c) => {
      const job = await this.ai.jobs.load(c, actor, lease.id, true);
      const valid =
        job.lease_owner === lease.workerId &&
        job.fencing_token === lease.token &&
        job.lease_valid &&
        ['waiting_external', 'cancel_requested'].includes(job.state);
      const known =
        valid &&
        charge !== undefined &&
        Number.isSafeInteger(charge) &&
        charge >= 0 &&
        charge <= p.request.route.price.microsPerUnit;
      await c.query(
        'UPDATE provider_requests SET status=$2,response=$3,external_id=$4 WHERE id=$1',
        [id, known ? 'received' : 'unknown', JSON.stringify(receipt), response?.responseId ?? null],
      );
      if (!valid) return false;
      if (!known) {
        if (job.state === 'waiting_external')
          await c.query(
            "UPDATE jobs SET state='reconciliation_required',result=$2,error_class='unknown_external',lease_until=NULL,version=version+1 WHERE id=$1",
            [lease.id, JSON.stringify({ ...receipt, fake: false })],
          );
        return false;
      }
      await this.ai.budget.finishIn(c, actor, p.reservation_id, 'reconcile', String(charge), id);
      if (job.state === 'cancel_requested') {
        await c.query(
          "UPDATE jobs SET state='cancelled',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify({ ...receipt, fake: false })],
        );
        return false;
      }
      // A received paid result is never submitted again even if local file handling fails.
      await c.query(
        "UPDATE jobs SET state='running',lease_until=clock_timestamp()+interval '45 seconds',version=version+1 WHERE id=$1",
        [lease.id],
      );
      return true;
    });
    if (!settle) return { fake: false as const, ...receipt };
    try {
      let bytes = response?.bytes;
      if (bytes && response?.mimeType === 'image/jpeg') {
        const runner = new DockerScanner('vega-media:local', 30000, 24 * 1024 * 1024, {
          memory: '256m',
          tmpfs: '/tmp:rw,noexec,nosuid,size=33554432',
          pids: '32',
        });
        const converted = await runner.run({
          operation: 'normalize_jpeg',
          bytes: bytes.toString('base64'),
        });
        if (typeof converted.bytes !== 'string')
          throw new IdentityError(422, 'GEMINI_IMAGE_CONVERSION_FAILED');
        bytes = Buffer.from(converted.bytes, 'base64');
      }
      return await tx(async (c) => {
        await this.ai.jobs.fenced(c, actor, lease);
        if (!bytes) throw new IdentityError(422, response ? 'GEMINI_IMAGE_UNAVAILABLE' : errorCode);
        const check = await this.geminiContext(
          c,
          actor,
          p.project_id,
          p.request.input,
          p.request.route,
        );
        if (check.context.hash !== p.request.context.hash)
          throw new IdentityError(409, 'VISUAL_CONTEXT_STALE');
        const image = bytes;
        const hash = digest(image);
        const upload = await this.edits.assets.create(actor, p.project_id, {
          filename: 'gemini-illustration.png',
          mime: 'image/png',
          size: image.length,
          hash,
        });
        async function* stream() {
          yield image;
        }
        await this.edits.assets.upload(actor, upload.id, stream());
        await this.edits.assets.finalize(actor, upload.id, hash);
        if (
          (await new AssetScanner(this.edits.assets, new DockerScanner()).scan(actor, upload.id))
            .state !== 'clean'
        )
          throw new IdentityError(422, 'GEMINI_IMAGE_REJECTED');
        const saved = await this.bibles.rights.addAsset(
          actor,
          upload.id,
          'Gemini illustration',
          {
            sourceVersionId: p.request.input.sourceVersionId,
            provider: 'gemini',
            model: p.request.route.model.id,
            contextHash: p.request.context.hash,
            requestId: id,
          },
          current.options.mode === 'edit' ? current.references[0]!.version.asset_id : undefined,
        );
        const result = {
          ...receipt,
          fake: false as const,
          provider: 'gemini',
          uploadId: upload.id,
          resultVersionId: saved.versionId,
          contextHash: p.request.context.hash,
        };
        await this.ai.jobs.fenced(c, actor, lease);
        await c.query('UPDATE visual_proposals SET result_version_id=$2 WHERE job_id=$1', [
          lease.id,
          saved.versionId,
        ]);
        await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
        await c.query(
          "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify(result)],
        );
        return result;
      });
    } catch (error) {
      return tx(async (c) => {
        await this.ai.jobs.fenced(c, actor, lease);
        const result = {
          ...receipt,
          fake: false as const,
          code: error instanceof IdentityError ? error.code : 'GEMINI_LOCAL_SAVE_FAILED',
        };
        await c.query(
          "UPDATE jobs SET state='failed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify(result)],
        );
        return result;
      });
    }
  }
  get(actor: Actor, id: string) {
    return this.ai.works.projects.run(actor, async (c) => {
      const p = await this.load(c, actor, id);
      const source =
        p.request.route.model.fake || !p.request.input.sourceVersionId
          ? null
          : await this.bibles.rights.version(c, actor, p.request.input.sourceVersionId);
      return {
        ...p,
        fake: p.request.route.model.fake,
        sourceUploadId: source?.upload_id,
        job: await this.ai.jobs.load(c, actor, id),
      };
    });
  }
  decide(
    actor: Actor,
    id: string,
    input: {
      decision: 'accepted' | 'rejected';
      identity: 'confirmed' | 'uncertain' | 'rejected';
      space: 'confirmed' | 'uncertain' | 'rejected';
      style: 'confirmed' | 'uncertain' | 'rejected';
      notes: string;
    },
  ) {
    if (
      !['accepted', 'rejected'].includes(input.decision) ||
      !input.notes?.trim() ||
      input.notes.length > 2000 ||
      [input.identity, input.space, input.style].some(
        (v) => !['confirmed', 'uncertain', 'rejected'].includes(v),
      )
    )
      throw new IdentityError(422, 'VISUAL_REVIEW_INVALID');
    if (
      input.decision === 'accepted' &&
      [input.identity, input.space, input.style].some((v) => v !== 'confirmed')
    )
      throw new IdentityError(409, 'VISUAL_CONTINUITY_REVIEW_REQUIRED');
    return this.ai.works.projects.run(actor, async (c) => {
      const p = await this.load(c, actor, id, true);
      await this.ai.works.projects.loadActive(c, actor, p.project_id, 'works.write', true);
      if (p.decision === input.decision && canonicalJson(p.review) === canonicalJson(input))
        return { id, decision: p.decision };
      if (p.decision !== 'pending' || !p.result_version_id)
        throw new IdentityError(409, 'VISUAL_PROPOSAL_TERMINAL');
      if (input.decision === 'accepted') {
        if (p.request.route.model.fake)
          await this.context(c, actor, p.project_id, p.request.input, p.request.route);
        else await this.geminiContext(c, actor, p.project_id, p.request.input, p.request.route);
      }
      await c.query('UPDATE visual_proposals SET decision=$2,review=$3 WHERE job_id=$1', [
        id,
        input.decision,
        JSON.stringify(input),
      ]);
      return { id, decision: input.decision };
    });
  }
}
