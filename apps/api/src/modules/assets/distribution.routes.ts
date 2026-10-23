import type { FastifyInstance } from 'fastify';
import {
  Distribution,
  Webhooks,
  Releases,
  Layouts,
  type IdentityService,
  type VisualBibles,
  type ChannelMetadata,
  type SimulatorScenario,
} from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureDistribution(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const service = new Distribution(new Releases(new Layouts(bibles.rights))),
    webhooks = new Webhooks(service),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid, id: uuid } },
    base = '/v1/projects/:projectId/distribution',
    project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  route('GET', base + '/capabilities', { params }, async (a, _b, _id, r) => {
    await service.projects.run(a, (c) => service.projects.load(c, a, project(r), 'works.export'));
    return { id: service.channel.id, ...service.channel.capabilities() };
  });
  route('GET', base, { params }, (a, _b, _id, r) => service.list(a, project(r)));
  route('GET', base + '/:id/statistics', { params }, (a, _b, id, r) =>
    service.statistics(a, project(r), id),
  );
  const submissionSchema = {
    params,
    body: {
      type: 'object',
      additionalProperties: false,
      required: ['releaseId', 'operationId', 'metadata'],
      properties: {
        releaseId: uuid,
        operationId: uuid,
        scenario: {
          enum: ['success', 'timeout-after-commit', 'timeout-before-commit', 'unsupported'],
        },
        metadata: {
          type: 'object',
          additionalProperties: false,
          required: ['version', 'title', 'locale', 'description'],
          properties: {
            version: { type: 'integer', minimum: 1 },
            title: { type: 'string', minLength: 1, maxLength: 300 },
            locale: { type: 'string' },
            description: { type: 'string', maxLength: 4000 },
            category: { type: 'string', maxLength: 500 },
            rights: { type: 'string', maxLength: 500 },
            ageRating: { enum: ['all', '12+', '16+', '18+'] },
            ads: { type: 'boolean' },
          },
        },
      },
    },
  };
  route('POST', base + '/preview', submissionSchema, (a, b, _id, r) =>
    service.preview(a, project(r), String(b.releaseId), b.metadata as unknown as ChannelMetadata),
  );
  route('POST', base, submissionSchema, (a, b, _id, r) =>
    service.prepare(
      a,
      project(r),
      String(b.releaseId),
      String(b.operationId),
      b.metadata as unknown as ChannelMetadata,
      b.scenario as SimulatorScenario | undefined,
    ),
  );
  route('GET', base + '/:id', { params }, (a, _b, id, r) => service.get(a, project(r), id));
  route('GET', base + '/webhooks/subscriptions', { params }, (a, _b, _id, r) =>
    webhooks.list(a, project(r)),
  );
  route(
    'POST',
    base + '/webhooks/subscriptions',
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['endpoint', 'eventType', 'keyRef'],
        properties: {
          endpoint: { type: 'string', maxLength: 2048 },
          eventType: {
            enum: ['distribution.published', 'distribution.recalled', 'distribution.unknown'],
          },
          keyRef: { type: 'string', pattern: '^webhook\\.[a-zA-Z0-9_-]{1,80}$' },
        },
      },
    },
    (a, b, _id, r) =>
      webhooks.subscribe(
        a,
        project(r),
        b as unknown as { endpoint: string; eventType: string; keyRef: string },
      ),
  );
  route(
    'POST',
    base + '/webhooks/subscriptions/:id',
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['keyRef', 'enabled'],
        properties: {
          keyRef: { type: 'string', pattern: '^webhook\\.[a-zA-Z0-9_-]{1,80}$' },
          enabled: { type: 'boolean' },
        },
      },
    },
    (a, b, id, r) => webhooks.configure(a, project(r), id, String(b.keyRef), Boolean(b.enabled)),
  );
  route(
    'POST',
    base + '/:id/reconcile',
    { params, body: { type: 'object', additionalProperties: false, properties: {} } },
    (a, _b, id, r) => service.reconcile(a, project(r), id),
  );
  route(
    'POST',
    base + '/:id/recall',
    { params, body: { type: 'object', additionalProperties: false, properties: {} } },
    (a, _b, id, r) => service.recall(a, project(r), id),
  );
}
