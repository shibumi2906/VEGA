import type { FastifyInstance } from 'fastify';
import {
  Distribution,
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
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid, id: uuid } },
    base = '/v1/projects/:projectId/distribution',
    project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  route('GET', base + '/capabilities', { params }, async () => ({
    id: service.channel.id,
    ...service.channel.capabilities(),
  }));
  route(
    'POST',
    base,
    {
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
            },
          },
        },
      },
    },
    (a, b, _id, r) =>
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
