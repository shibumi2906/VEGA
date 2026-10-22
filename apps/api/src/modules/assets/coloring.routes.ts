import type { FastifyInstance } from 'fastify';
import {
  Coloring,
  ColoringExports,
  ColoringGeneration,
  VisualGeneration,
  AiService,
  Works,
  type VisualBibles,
  type IdentityService,
} from '@vega/application';
import { coloringTemplate, type ColoringDocument } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureColoring(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const service = new Coloring(bibles.rights),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
    idParams = {
      type: 'object',
      required: ['projectId', 'id'],
      properties: { projectId: uuid, id: uuid },
    },
    base = '/v1/projects/:projectId/coloring';
  const generation = new ColoringGeneration(
    service,
    new VisualGeneration(new AiService(new Works(service.projects.pool, identity)), bibles),
  );
  const exports = new ColoringExports(service, bibles);
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  route(
    'POST',
    base + '/proposals',
    {
      params,
      body: {
        type: 'object',
        required: ['quoteId', 'sourceVersionId', 'bibleVersionId', 'seed', 'document'],
        additionalProperties: false,
        properties: {
          quoteId: uuid,
          sourceVersionId: uuid,
          bibleVersionId: uuid,
          seed: { type: 'integer', minimum: 0, maximum: 2147483647 },
          document: { type: 'object' },
        },
      },
    },
    (a, b, _id, r) =>
      generation.create(a, project(r), b as unknown as Parameters<ColoringGeneration['create']>[2]),
  );
  route('GET', base + '/proposals/:id', { params: idParams }, async (a, _b, id, r) => {
    const p = await generation.get(a, id);
    if (p.project_id !== project(r)) throw new Error('PROPOSAL_SCOPE_INVALID');
    return p;
  });
  route(
    'POST',
    base + '/proposals/:id/decision',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['decision', 'review'],
        additionalProperties: false,
        properties: {
          decision: { enum: ['accepted', 'rejected'] },
          review: { type: 'string', minLength: 1, maxLength: 2000 },
        },
      },
    },
    async (a, b, id, r) => {
      const p = await generation.get(a, id);
      if (p.project_id !== project(r)) throw new Error('PROPOSAL_SCOPE_INVALID');
      return generation.decide(a, id, b.decision as 'accepted' | 'rejected', b.review as string);
    },
  );
  route(
    'POST',
    base + '/:id/exports',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['format'],
        additionalProperties: false,
        properties: {
          format: { enum: ['svg', 'png', 'pdf'] },
          review: { type: 'string', maxLength: 2000 },
        },
      },
    },
    (a, b, id, r) =>
      exports.create(a, project(r), id, b.format as string, b.review as string | undefined),
  );
  route('GET', base, { params }, (a, _b, _id, r) => service.list(a, project(r)));
  route(
    'POST',
    base + '/create',
    { params, body: { type: 'object', additionalProperties: false } },
    (a, _b, _id, r) =>
      service.save(a, project(r), { document: coloringTemplate(), expectedVersion: 0 }),
  );
  route(
    'POST',
    base,
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['document', 'expectedVersion'],
        properties: {
          document: { type: 'object' },
          documentId: uuid,
          expectedVersion: { type: 'integer', minimum: 0 },
        },
      },
    },
    (a, b, _id, r) =>
      service.save(a, project(r), {
        document: b.document as unknown as ColoringDocument,
        ...(b.documentId ? { documentId: b.documentId as string } : {}),
        expectedVersion: b.expectedVersion as number,
      }),
  );
  route('GET', base + '/:id', { params: idParams }, (a, _b, id, r) =>
    service.get(a, project(r), id),
  );
  route('GET', base + '/:id/svg', { params: idParams }, (a, _b, id, r) =>
    service.svg(a, project(r), id),
  );
}
