import type { FastifyInstance } from 'fastify';
import {
  Adaptations,
  AdaptationMappings,
  ImpactAnalysis,
  type IdentityService,
} from '@vega/application';
import {
  formatProfileSchema,
  creativeMandateSchema,
  versionRefSchema,
  dependencyTypes,
} from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureAdaptations(
  server: FastifyInstance,
  identity: IdentityService,
  adaptations: Adaptations,
) {
  const impact = new ImpactAnalysis(new AdaptationMappings(adaptations));
  const mappings = new AdaptationMappings(adaptations);
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = {
      type: 'object',
      required: ['projectId'],
      additionalProperties: false,
      properties: { projectId: uuid },
    },
    idParams = {
      type: 'object',
      required: ['projectId', 'id'],
      additionalProperties: false,
      properties: { projectId: uuid, id: uuid },
    },
    base = '/v1/projects/:projectId/adaptations';
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  route(
    'POST',
    base,
    {
      params,
      body: {
        type: 'object',
        required: ['profile', 'mandate'],
        additionalProperties: false,
        properties: {
          profile: formatProfileSchema,
          mandate: creativeMandateSchema,
          adaptationId: uuid,
          expectedVersion: { type: 'integer', minimum: 1 },
        },
      },
    },
    (a, b, _id, r) =>
      adaptations.create(a, project(r), b as unknown as Parameters<Adaptations['create']>[2]),
  );
  route('GET', base + '/:id', { params: idParams }, (a, _b, id, r) =>
    adaptations.get(a, project(r), id),
  );
  route(
    'POST',
    base + '/:id/check',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['text', 'facts', 'confirmedCheckpoints'],
        additionalProperties: false,
        properties: {
          text: { type: 'string', maxLength: 1000000 },
          facts: {
            type: 'array',
            maxItems: 1000,
            items: { type: 'string', minLength: 1, maxLength: 10000 },
          },
          confirmedCheckpoints: {
            type: 'array',
            maxItems: 1000,
            items: { type: 'string', minLength: 1, maxLength: 10000 },
          },
        },
      },
    },
    (a, b, id, r) =>
      adaptations.check(a, project(r), id, b as unknown as Parameters<Adaptations['check']>[3]),
  );
  const refs = { type: 'array', minItems: 1, maxItems: 100, items: versionRefSchema };
  route(
    'POST',
    base + '/:id/mappings',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['entries', 'expectedVersion'],
        additionalProperties: false,
        properties: {
          expectedVersion: { type: 'integer', minimum: 0 },
          entries: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: {
              type: 'object',
              required: ['id', 'type', 'description', 'sources', 'consumers'],
              additionalProperties: false,
              properties: {
                id: uuid,
                type: { enum: dependencyTypes },
                description: { type: 'string', minLength: 1, maxLength: 10000 },
                sources: refs,
                consumers: refs,
              },
            },
          },
        },
      },
    },
    (a, b, id, r) =>
      mappings.save(
        a,
        project(r),
        id,
        b.entries as Parameters<AdaptationMappings['save']>[3],
        b.expectedVersion as number,
      ),
  );
  route('GET', base + '/mappings/:id', { params: idParams }, (a, _b, id, r) =>
    mappings.get(a, project(r), id),
  );
  route(
    'POST',
    base + '/graph',
    {
      params,
      body: {
        type: 'object',
        required: ['sources'],
        additionalProperties: false,
        properties: {
          sources: refs,
          transitive: { type: 'boolean' },
          reverse: { type: 'boolean' },
        },
      },
    },
    (a, b, _id, r) =>
      mappings.graph(
        a,
        project(r),
        b.sources as Parameters<AdaptationMappings['graph']>[2],
        b.transitive as boolean | undefined,
        b.reverse as boolean | undefined,
      ),
  );
  route('GET', base + '/impact', { params }, (a, _b, _id, r) => impact.list(a, project(r)));
  route('GET', base + '/impact/:id', { params: idParams }, (a, _b, id, r) =>
    impact.get(a, project(r), id),
  );
}
