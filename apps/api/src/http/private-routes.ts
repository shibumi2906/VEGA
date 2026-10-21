import { withOperation } from '@vega/observability';
import { Idempotency, IdentityError, type Actor, type IdentityService } from '@vega/application';
import type { FastifyInstance, FastifySchema, FastifyRequest } from 'fastify';
import { SessionGuard } from './auth.guard.js';
import { ApiError } from './foundation.js';

const idempotency = new WeakMap<FastifyInstance, Idempotency>();
export const configureIdempotency = (server: FastifyInstance, service: Idempotency) =>
  idempotency.set(server, service);

export function privateRoutes(server: FastifyInstance, identity: IdentityService) {
  const guard = new SessionGuard(identity);
  return (
    method: 'GET' | 'POST' | 'DELETE' | 'PATCH',
    url: string,
    schema: FastifySchema,
    work: (
      actor: Actor,
      body: Record<string, unknown>,
      id: string,
      request: FastifyRequest,
    ) => Promise<unknown>,
    bodyLimit = 1048576,
  ) => {
    server.route({
      method,
      url,
      schema,
      bodyLimit,
      preValidation: async (request) => {
        if (method !== 'GET') guard.origin(request);
      },
      handler: async (request, reply) => {
        try {
          const actor = await guard.authorize(request, method !== 'GET');
          const body = (request.body ?? {}) as Record<string, unknown>;
          if (method !== 'GET' && typeof body.expectedVersion === 'number') {
            const submitted = request.headers['if-match'];
            if (submitted === undefined)
              throw new ApiError(428, 'PRECONDITION_REQUIRED', 'If-Match is required');
            if (submitted !== `"v${body.expectedVersion}"`)
              throw new ApiError(412, 'PRECONDITION_FAILED', 'Reload the current version');
          }

          const result = await withOperation(
            { correlationId: String(reply.getHeader('x-correlation-id')) },
            async () => {
              const action = () =>
                work(
                  actor,
                  (request.body ?? {}) as Record<string, unknown>,
                  (request.params as { id?: string }).id ?? '',
                  request,
                );
              const key = request.headers['idempotency-key'];
              if (key === undefined) return action();
              const eligible =
                method === 'POST' &&
                (url.startsWith('/v1/projects/:id/canon') ||
                  url.endsWith('/seed') ||
                  url.includes('/assumptions') ||
                  url.startsWith('/v1/jobs') ||
                  url.startsWith('/v1/resources') ||
                  (url.startsWith('/v1/assets/uploads') &&
                    !url.endsWith('/content') &&
                    !url.endsWith('/scan')) ||
                  url.startsWith('/v1/projects/:projectId/works/') ||
                  url.startsWith('/v1/projects/:projectId/ai/') ||
                  url.startsWith('/v1/ai/jobs/'));
              const service = idempotency.get(server);
              if (!eligible || !service || typeof key !== 'string')
                throw new IdentityError(422, 'IDEMPOTENCY_UNSUPPORTED');
              const stored = await service.execute(
                actor,
                method + ' ' + request.url,
                key,
                request.body ?? {},
                action,
              );
              reply.header('x-operation-id', stored.operationId);
              return stored.result;
            },
          );
          if (result === undefined) return reply.code(204).send();
          if (
            typeof result === 'object' &&
            result !== null &&
            'version' in result &&
            typeof result.version === 'number'
          )
            reply.header('etag', `"v${result.version}"`);
          if (
            typeof result === 'object' &&
            result !== null &&
            'etag' in result &&
            typeof result.etag === 'string'
          )
            reply.header('etag', result.etag);
          return result;
        } catch (error) {
          if (error instanceof IdentityError)
            throw new ApiError(
              error.code === 'PROJECT_VERSION_CONFLICT' ? 412 : error.status,
              error.code,
              error.code,
            );
          if (
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            ['23503', '23505', '23514', '22P02'].includes(String(error.code))
          )
            throw new ApiError(
              422,
              'INVALID_REFERENCE_OR_CONFLICT',
              'Check the supplied values and access',
            );
          throw error;
        }
      },
    });
  };
}
export const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', format: 'uuid' } },
  additionalProperties: false,
} as const;
