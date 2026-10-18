import { Telemetry } from '@vega/observability';
import type { IdentityService, Operations } from '@vega/application';
import type { FastifyInstance } from 'fastify';
import { privateRoutes } from '../../http/private-routes.js';
export function configureOperations(
  server: FastifyInstance,
  identity: IdentityService,
  operations: Operations,
): void {
  const telemetry = new Telemetry(),
    starts = new WeakMap<object, number>();
  server.addHook('onRequest', async (request) => {
    starts.set(request, performance.now());
  });
  server.addHook('onResponse', async (request, reply) => {
    const path = request.routeOptions.url ?? '';
    const operation = path.startsWith('/v1/identity')
      ? 'identity'
      : path.startsWith('/v1/projects')
        ? 'projects'
        : path.startsWith('/v1/access')
          ? 'access'
          : path.startsWith('/v1/operations')
            ? 'operations'
            : path === '/health' || path === '/ready'
              ? 'health'
              : 'other';
    telemetry.record(
      operation,
      reply.statusCode < 400,
      performance.now() - (starts.get(request) ?? performance.now()),
    );
  });
  const route = privateRoutes(server, identity);
  route(
    'GET',
    '/v1/operations/audit',
    {
      querystring: {
        type: 'object',
        additionalProperties: false,
        properties: {
          targetId: { type: 'string', format: 'uuid' },
          after: { type: 'string', format: 'date-time' },
          before: { type: 'string', format: 'date-time' },
        },
      },
    },
    async (actor, _body, _id, request) =>
      operations.audit(
        actor,
        request.query as { targetId?: string; after?: string; before?: string },
      ),
  );
  route('GET', '/v1/operations/metrics', {}, async (actor) => {
    await operations.mayRead(actor);
    return telemetry.snapshot();
  });
}
