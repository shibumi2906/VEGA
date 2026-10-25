import type { FastifyInstance } from 'fastify';
import { shortFormBriefSchema } from '@vega/domain';
import type { IdentityService, Seeds } from '@vega/application';
import { privateRoutes, idParams } from '../../http/private-routes.js';
export function configureSeeds(server: FastifyInstance, identity: IdentityService, seeds: Seeds) {
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' };
  route('GET', '/v1/projects/:id/seed', { params: idParams }, async (a, _b, id) =>
    seeds.list(a, id),
  );
  route(
    'POST',
    '/v1/projects/:id/seed',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['synopsis'],
        additionalProperties: false,
        properties: {
          synopsis: { type: 'string', minLength: 1, maxLength: 100000 },
          world: { type: 'string', maxLength: 100000 },
          characters: { type: 'string', maxLength: 100000 },
          inputs: { type: 'array', maxItems: 100, items: uuid },
          brief: shortFormBriefSchema,
        },
      },
    },
    async (a, b, id) => seeds.create(a, id, b as unknown as Parameters<Seeds['create']>[2]),
  );
  route(
    'POST',
    '/v1/projects/:id/assumptions',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['seedId', 'origin', 'source', 'significant', 'statement'],
        additionalProperties: false,
        properties: {
          seedId: uuid,
          origin: { enum: ['ai', 'user'] },
          source: { type: 'string', minLength: 1, maxLength: 500 },
          significant: { type: 'boolean' },
          statement: { type: 'string', minLength: 1, maxLength: 10000 },
        },
      },
    },
    async (a, b, id) => seeds.propose(a, id, b as unknown as Parameters<Seeds['propose']>[2]),
  );
  route(
    'POST',
    '/v1/projects/:id/assumptions/:assumptionId/decision',
    {
      params: {
        ...idParams,
        required: ['id', 'assumptionId'],
        properties: { ...idParams.properties, assumptionId: uuid },
      },
      body: {
        type: 'object',
        required: ['expectedVersion', 'decision', 'reason'],
        additionalProperties: false,
        properties: {
          expectedVersion: { type: 'integer', minimum: 1 },
          decision: { enum: ['accepted', 'changed', 'rejected'] },
          statement: { type: 'string', maxLength: 10000 },
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
        },
      },
    },
    async (a, b, id, request) =>
      seeds.decide(
        a,
        id,
        (request.params as { assumptionId: string }).assumptionId,
        b as unknown as Parameters<Seeds['decide']>[3],
      ),
  );
}
