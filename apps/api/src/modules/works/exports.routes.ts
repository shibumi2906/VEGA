import type { FastifyInstance } from 'fastify';
import { ScreenplayExports, type IdentityService } from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureExports(
  server: FastifyInstance,
  identity: IdentityService,
  exports: ScreenplayExports,
) {
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' };
  route(
    'POST',
    '/v1/projects/:projectId/works/:workId/branches/:branchId/exports',
    {
      params: {
        type: 'object',
        required: ['projectId', 'workId', 'branchId'],
        properties: { projectId: uuid, workId: uuid, branchId: uuid },
        additionalProperties: false,
      },
      body: {
        type: 'object',
        required: ['revisionId', 'format', 'profile'],
        properties: {
          revisionId: uuid,
          format: { enum: ['docx', 'rtf', 'txt', 'json', 'pdf', 'csv'] },
          profile: {
            type: 'object',
            required: ['version', 'mode', 'notes', 'title', 'author'],
            properties: {
              version: { const: 1 },
              mode: { enum: ['clean', 'production'] },
              notes: { enum: ['exclude', 'visible'] },
              title: { type: 'string', maxLength: 500 },
              author: { type: 'string', maxLength: 500 },
              productionSetId: uuid,
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
    },
    async (a, b, _id, r) => {
      const p = r.params as { projectId: string; workId: string; branchId: string };
      return exports.create(
        a,
        { ...p, organizationId: a.organizationId },
        b.revisionId as string,
        b.format as string,
        b.profile as Parameters<ScreenplayExports['create']>[4],
      );
    },
  );
  route(
    'GET',
    '/v1/exports/:id',
    {
      params: {
        type: 'object',
        required: ['id'],
        properties: { id: uuid },
        additionalProperties: false,
      },
    },
    (a, _b, id) => exports.get(a, id),
  );
}
