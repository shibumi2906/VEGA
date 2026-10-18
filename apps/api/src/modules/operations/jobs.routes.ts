import type { FastifyInstance } from 'fastify';
import { JobRecovery, type IdentityService, type Jobs } from '@vega/application';
import { privateRoutes, idParams } from '../../http/private-routes.js';
export function configureJobs(server: FastifyInstance, identity: IdentityService, jobs: Jobs) {
  const recovery = new JobRecovery(jobs);
  const route = privateRoutes(server, identity);
  route(
    'GET',
    '/v1/jobs',
    {
      querystring: {
        type: 'object',
        required: ['projectId'],
        additionalProperties: false,
        properties: { projectId: { type: 'string', format: 'uuid' } },
      },
    },
    async (actor, _b, _id, request) =>
      jobs.list(actor, (request.query as { projectId: string }).projectId),
  );
  route('POST', '/v1/jobs/:id/cancel', { params: idParams }, async (actor, _b, id) =>
    recovery.cancel(actor, id),
  );
  route('POST', '/v1/jobs/:id/retry', { params: idParams }, async (actor, _b, id) =>
    recovery.retry(actor, id),
  );
  route('POST', '/v1/jobs/:id/reconcile', { params: idParams }, async (actor, _b, id) =>
    recovery.reconcile(actor, id),
  );
  route(
    'POST',
    '/v1/jobs',
    {
      body: {
        type: 'object',
        required: ['projectId', 'items'],
        additionalProperties: false,
        properties: {
          projectId: { type: 'string', format: 'uuid' },
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: { type: 'string', maxLength: 10000 },
          },
        },
      },
    },
    async (actor, b) => jobs.create(actor, String(b.projectId), b.items as string[]),
  );
  route('GET', '/v1/jobs/:id', { params: idParams }, async (actor, _b, id) => jobs.get(actor, id));
}
