import type { FastifyInstance } from 'fastify';
import { Imports, type IdentityService } from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureImports(
  server: FastifyInstance,
  identity: IdentityService,
  imports: Imports,
) {
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = {
      type: 'object',
      required: ['projectId', 'id'],
      properties: { projectId: uuid, id: uuid },
      additionalProperties: false,
    },
    base = '/v1/projects/:projectId/imports';
  route(
    'GET',
    base + '/:id/source-page',
    {
      params,
      querystring: {
        type: 'object',
        required: ['page'],
        properties: { page: { type: 'string', pattern: '^([1-9]|[1-4][0-9]|50)$' } },
        additionalProperties: false,
      },
    },
    async (a, _b, id, r) =>
      imports.sourcePage(
        a,
        (r.params as { projectId: string }).projectId,
        id,
        Number((r.query as { page: string }).page),
      ),
  );
  route(
    'POST',
    base,
    {
      params: {
        type: 'object',
        required: ['projectId'],
        properties: { projectId: uuid },
        additionalProperties: false,
      },
      body: {
        type: 'object',
        required: ['requestKey', 'title', 'format', 'encoding', 'bytes'],
        properties: {
          requestKey: uuid,
          title: { type: 'string', minLength: 1, maxLength: 200 },
          format: { enum: ['fountain', 'fdx', 'docx', 'rtf', 'txt', 'paste', 'pdf', 'ocr'] },
          encoding: { enum: ['utf-8', 'utf-16le', 'windows-1251', 'windows-1252'] },
          bytes: { type: 'string', maxLength: 22369624 },
        },
        additionalProperties: false,
      },
    },
    async (a, b, _id, r) =>
      imports.dryRun(
        a,
        (r.params as { projectId: string }).projectId,
        b as unknown as Parameters<Imports['dryRun']>[2],
      ),
    24 * 1024 * 1024,
  );
  route('GET', base + '/:id', { params }, async (a, _b, id, r) =>
    imports.get(a, (r.params as { projectId: string }).projectId, id),
  );
  route(
    'POST',
    base + '/:id/corrections',
    {
      params,
      body: {
        type: 'object',
        required: ['expectedVersion', 'corrections'],
        properties: {
          expectedVersion: { type: 'integer', minimum: 1 },
          corrections: {
            type: 'object',
            required: ['blocks', 'order', 'reviewedIssues', 'unsupportedConfirmed'],
            additionalProperties: false,
            properties: {
              blocks: {
                type: 'array',
                minItems: 1,
                maxItems: 9999,
                items: {
                  type: 'object',
                  required: ['id', 'type', 'text', 'entityId'],
                  additionalProperties: false,
                  properties: {
                    id: uuid,
                    type: { type: 'string', maxLength: 50 },
                    text: { type: 'string', maxLength: 100000 },
                    entityId: { anyOf: [uuid, { type: 'null' }] },
                  },
                },
              },
              order: { type: 'array', maxItems: 9999, items: uuid },
              reviewedIssues: {
                type: 'array',
                maxItems: 10000,
                items: { type: 'string', maxLength: 100 },
              },
              unsupportedConfirmed: { type: 'boolean' },
            },
          },
        },
        additionalProperties: false,
      },
    },
    async (a, b, id, r) =>
      imports.correct(
        a,
        (r.params as { projectId: string }).projectId,
        id,
        b as unknown as Parameters<Imports['correct']>[3],
      ),
    8 * 1024 * 1024,
  );
  route(
    'POST',
    base + '/:id/commit',
    {
      params,
      body: {
        type: 'object',
        required: ['expectedVersion', 'confirm'],
        properties: {
          expectedVersion: { type: 'integer', minimum: 1 },
          confirm: { type: 'boolean' },
        },
        additionalProperties: false,
      },
    },
    async (a, b, id, r) =>
      imports.commit(
        a,
        (r.params as { projectId: string }).projectId,
        id,
        b as unknown as Parameters<Imports['commit']>[3],
      ),
  );
  route(
    'POST',
    base + '/:id/cancel',
    {
      params,
      body: {
        type: 'object',
        required: ['expectedVersion'],
        properties: { expectedVersion: { type: 'integer', minimum: 1 } },
        additionalProperties: false,
      },
    },
    async (a, b, id, r) =>
      imports.cancel(
        a,
        (r.params as { projectId: string }).projectId,
        id,
        b.expectedVersion as number,
      ),
  );
}
