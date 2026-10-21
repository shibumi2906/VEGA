import type { FastifyInstance } from 'fastify';
import {
  AiService,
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
        capability: { enum: ['text.rewrite', 'screenplay.scene', 'story.plan'] },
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
