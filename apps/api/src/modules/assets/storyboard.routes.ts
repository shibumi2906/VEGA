import type { FastifyInstance } from 'fastify';
import {
  Storyboards,
  StoryboardExports,
  type VisualBibles,
  type IdentityService,
} from '@vega/application';
import type { StoryboardDocument } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureStoryboards(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const service = new Storyboards(bibles.rights),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
    idParams = {
      type: 'object',
      required: ['projectId', 'id'],
      properties: { projectId: uuid, id: uuid },
    },
    base = '/v1/projects/:projectId/storyboards';
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  const exports = new StoryboardExports(service);
  route(
    'POST',
    base + '/:id/exports',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['format'],
        additionalProperties: false,
        properties: { format: { enum: ['pdf', 'csv', 'json', 'editable'] } },
      },
    },
    (a, b, id, r) => exports.create(a, project(r), id, b.format as string),
  );
  route('GET', base + '/exports/:id', { params: idParams }, async (a, _b, id, r) => {
    const job = await exports.artifacts.jobs.get(a, id);
    if (job.project_id !== project(r)) throw new Error('STORYBOARD_EXPORT_SCOPE');
    return exports.artifacts.get(a, id);
  });
  route('GET', base, { params }, (a, _b, _id, r) => service.list(a, project(r)));
  route('GET', base + '/:id', { params: idParams }, (a, _b, id, r) =>
    service.get(a, project(r), id),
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
        document: b.document as unknown as StoryboardDocument,
        ...(b.documentId ? { documentId: b.documentId as string } : {}),
        expectedVersion: b.expectedVersion as number,
      }),
  );
}
