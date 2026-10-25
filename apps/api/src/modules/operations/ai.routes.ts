import { generationBatchSchema, shortFormBriefSchema } from '@vega/domain';
import type { FastifyInstance } from 'fastify';
import {
  AiService,
  ApproveBundle,
  Canon,
  Continuity,
  CanonSnapshots,
  GenerationBatches,
  generationFormats,
  StoryPlans,
  ScreenplayGeneration,
  type IdentityService,
} from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureAi(server: FastifyInstance, identity: IdentityService, ai: AiService) {
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    text = { type: 'string', maxLength: 100 },
    projectParams = {
      type: 'object',
      required: ['projectId'],
      properties: { projectId: uuid },
      additionalProperties: false,
    },
    idParams = {
      type: 'object',
      required: ['id'],
      properties: { id: uuid },
      additionalProperties: false,
    };
  const body = (required: string[], properties: Record<string, unknown>) => ({
    type: 'object',
    required,
    properties,
    additionalProperties: false,
  });
  const plans = new StoryPlans(ai);
  const approval = new ApproveBundle(
    ai.works,
    new CanonSnapshots(new Continuity(new Canon(ai.works.projects))),
  );
  route('GET', '/v1/projects/:projectId/ai/approval', { params: projectParams }, (a, _b, _id, r) =>
    approval.options(a, (r.params as { projectId: string }).projectId),
  );
  const selectionSchema = {
    type: 'object',
    required: ['canonId', 'revisions'],
    additionalProperties: false,
    properties: {
      canonId: uuid,
      revisions: {
        type: 'array',
        minItems: 1,
        maxItems: 100,
        items: {
          type: 'object',
          required: ['scope', 'revisionId', 'hash', 'version'],
          additionalProperties: false,
          properties: {
            scope: {
              type: 'object',
              required: ['organizationId', 'projectId', 'workId', 'branchId'],
              additionalProperties: false,
              properties: { organizationId: uuid, projectId: uuid, workId: uuid, branchId: uuid },
            },
            revisionId: uuid,
            hash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
            version: { type: 'integer', minimum: 1 },
          },
        },
      },
    },
  };
  route(
    'POST',
    '/v1/projects/:projectId/ai/approval/preview',
    { params: projectParams, body: body(['selection'], { selection: selectionSchema }) },
    (a, b, _id, r) =>
      approval.preview(
        a,
        (r.params as { projectId: string }).projectId,
        b.selection as Parameters<ApproveBundle['preview']>[2],
      ),
  );
  route(
    'POST',
    '/v1/projects/:projectId/ai/approval/commit',
    {
      params: projectParams,
      body: body(['selection', 'token', 'reason'], {
        selection: selectionSchema,
        token: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        reason: { type: 'string', minLength: 1, maxLength: 1000 },
      }),
    },
    (a, b, _id, r) =>
      approval.approve(
        a,
        (r.params as { projectId: string }).projectId,
        b.selection as Parameters<ApproveBundle['preview']>[2],
        b.token as string,
        b.reason as string,
      ),
  );

  route('GET', '/v1/projects/:projectId/ai/formats', { params: projectParams }, async () => ({
    items: generationFormats,
  }));
  route(
    'POST',
    '/v1/projects/:projectId/ai/batches',
    {
      params: projectParams,
      body: generationBatchSchema,
    },
    (a, b, _id, r) =>
      new GenerationBatches(ai).start(
        a,
        (r.params as { projectId: string }).projectId,
        b as unknown as Parameters<GenerationBatches['start']>[2],
      ),
  );
  route(
    'GET',
    '/v1/projects/:projectId/ai/batches/:id',
    {
      params: {
        type: 'object',
        required: ['projectId', 'id'],
        properties: { projectId: uuid, id: uuid },
        additionalProperties: false,
      },
    },
    (a, _b, id, r) =>
      new GenerationBatches(ai).get(a, (r.params as { projectId: string }).projectId, id),
  );

  route(
    'POST',
    '/v1/projects/:projectId/ai/screenplay',
    { params: projectParams, body: body(['planId', 'quoteId'], { planId: uuid, quoteId: uuid }) },
    (a, b, _id, r) =>
      new ScreenplayGeneration(ai).start(
        a,
        (r.params as { projectId: string }).projectId,
        b.planId as string,
        b.quoteId as string,
      ),
  );
  route('GET', '/v1/projects/:projectId/ai/plans', { params: projectParams }, (a, _b, _id, r) =>
    plans.list(a, (r.params as { projectId: string }).projectId),
  );
  route(
    'POST',
    '/v1/projects/:projectId/ai/plans',
    {
      params: projectParams,
      body: body(['seed'], {
        seed: {
          type: 'object',
          properties: {
            synopsis: { type: 'string', maxLength: 100000 },
            world: { type: 'string', maxLength: 100000 },
            characters: { type: 'string', maxLength: 100000 },
            brief: shortFormBriefSchema,
          },
          additionalProperties: false,
        },
        sceneCount: { type: 'integer', minimum: 1, maximum: 100 },
        targetWords: { type: 'integer', minimum: 20, maximum: 1000 },
        strictMode: { type: 'boolean' },
        routeId: text,
      }),
    },
    (a, b, _id, r) =>
      plans.create(
        a,
        (r.params as { projectId: string }).projectId,
        b as unknown as Parameters<StoryPlans['create']>[2],
      ),
  );
  const planParams = {
    type: 'object',
    required: ['projectId', 'id'],
    properties: { projectId: uuid, id: uuid },
    additionalProperties: false,
  };
  route(
    'POST',
    '/v1/ai/jobs/:id/retry-quote',
    { params: idParams, body: body([], {}) },
    (a, _b, id) => new ScreenplayGeneration(ai).retryQuote(a, id),
  );
  route(
    'POST',
    '/v1/ai/jobs/:id/retry-scenes',
    { params: idParams, body: body(['quoteId'], { quoteId: uuid }) },
    (a, b, id) => new ScreenplayGeneration(ai).retry(a, id, b.quoteId as string),
  );
  route('GET', '/v1/projects/:projectId/ai/plans/:id', { params: planParams }, (a, _b, id, r) =>
    plans.get(a, (r.params as { projectId: string }).projectId, id),
  );
  route(
    'POST',
    '/v1/projects/:projectId/ai/plans/:id/confirm',
    { params: planParams, body: body([], {}) },
    (a, _b, id, r) => plans.confirm(a, (r.params as { projectId: string }).projectId, id),
  );
  route('GET', '/v1/projects/:projectId/ai/settings', { params: projectParams }, (a, _b, _id, r) =>
    ai.settings(a, (r.params as { projectId: string }).projectId),
  );
  route(
    'POST',
    '/v1/ai/settings',
    {
      body: body(['allowedRoutes'], {
        allowedRoutes: { type: 'array', maxItems: 20, items: text, uniqueItems: true },
      }),
    },
    (a, b) => ai.configure(a, b.allowedRoutes as string[]),
  );
  route(
    'POST',
    '/v1/projects/:projectId/ai/budget',
    {
      params: projectParams,
      body: body(['limitMicros', 'currency'], {
        limitMicros: { type: 'string', pattern: '^(0|[1-9][0-9]{0,14})$' },
        currency: { const: 'USD' },
      }),
    },
    (a, b, _id, r) =>
      ai.budget.configure(
        a,
        (r.params as { projectId: string }).projectId,
        b.limitMicros as string,
        b.currency as string,
      ),
  );
  route('GET', '/v1/projects/:projectId/ai/budget', { params: projectParams }, (a, _b, _id, r) =>
    ai.budget.view(a, (r.params as { projectId: string }).projectId),
  );
  route(
    'POST',
    '/v1/projects/:projectId/ai/quotes',
    {
      params: projectParams,
      body: body(['routeId', 'capability', 'maxUnits'], {
        routeId: text,
        capability: {
          enum: [
            'text.rewrite',
            'screenplay.scene',
            'story.plan',
            'book.chapter',
            'image.variant',
            'coloring.lineart',
            'education.learner',
            'education.key',
            'narrative.branch',
          ],
        },
        maxUnits: { type: 'integer', minimum: 1, maximum: 10000 },
        chunks: { type: 'integer', minimum: 1, maximum: 100 },
      }),
    },
    (a, b, _id, r) =>
      ai.budget.quote(
        a,
        (r.params as { projectId: string }).projectId,
        b.routeId as string,
        b.capability as string,
        b.maxUnits as number,
        b.chunks as number | undefined,
      ),
  );
  route(
    'POST',
    '/v1/projects/:projectId/ai/jobs',
    {
      params: projectParams,
      body: body(['workId', 'branchId', 'revisionId', 'quoteId', 'nodeId'], {
        workId: uuid,
        branchId: uuid,
        revisionId: uuid,
        quoteId: uuid,
        nodeId: uuid,
      }),
    },
    (a, b, _id, r) =>
      ai.create(
        a,
        {
          organizationId: a.organizationId,
          projectId: (r.params as { projectId: string }).projectId,
          workId: b.workId as string,
          branchId: b.branchId as string,
        },
        {
          revisionId: b.revisionId as string,
          quoteId: b.quoteId as string,
          nodeId: b.nodeId as string,
        },
      ),
  );
  route('GET', '/v1/projects/:projectId/ai/jobs', { params: projectParams }, (a, _b, _id, r) =>
    ai.list(a, (r.params as { projectId: string }).projectId),
  );
  route('GET', '/v1/ai/jobs/:id', { params: idParams }, (a, _b, id) => ai.get(a, id));
  route('GET', '/v1/ai/jobs/:id/compare', { params: idParams }, (a, _b, id) => ai.compare(a, id));
  route(
    'POST',
    '/v1/ai/jobs/:id/decision',
    {
      params: idParams,
      body: body(['decision'], { decision: { enum: ['accepted', 'rejected'] } }),
    },
    (a, b, id) => ai.decide(a, id, b.decision as 'accepted' | 'rejected'),
  );
}
