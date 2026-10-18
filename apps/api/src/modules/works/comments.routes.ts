import type { FastifyInstance } from 'fastify';
import { Comments, type Collaboration, type IdentityService } from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureComments(
  server: FastifyInstance,
  identity: IdentityService,
  sync: Collaboration,
) {
  const route = privateRoutes(server, identity),
    service = new Comments(sync),
    uuid = { type: 'string', format: 'uuid' },
    base = '/v1/projects/:projectId/works/:workId/branches/:branchId/comments';
  const p = { projectId: uuid, workId: uuid, branchId: uuid },
    params = {
      type: 'object',
      required: Object.keys(p),
      properties: p,
      additionalProperties: false,
    },
    idParams = { ...params, required: [...params.required, 'id'], properties: { ...p, id: uuid } };
  const reply = {
    body: { type: 'string', minLength: 1, maxLength: 10000 },
    mentions: { type: 'array', maxItems: 20, uniqueItems: true, items: uuid },
    attachments: { type: 'array', maxItems: 10, uniqueItems: true, items: uuid },
  };
  const scope = (organizationId: string, params: unknown) => {
    const p = params as { projectId: string; workId: string; branchId: string };
    return { organizationId, projectId: p.projectId, workId: p.workId, branchId: p.branchId };
  };
  route('GET', base, { params }, async (a, _b, _id, r) =>
    service.list(a, scope(a.organizationId, r.params)),
  );
  route(
    'POST',
    base,
    {
      params,
      body: {
        type: 'object',
        required: ['body', 'documentId', 'epoch', 'revisionId', 'nodeId', 'start', 'end'],
        properties: {
          ...reply,
          documentId: uuid,
          epoch: uuid,
          revisionId: uuid,
          nodeId: uuid,
          start: { type: 'integer', minimum: 0 },
          end: { type: 'integer', minimum: 0 },
          suggestion: { type: 'string', maxLength: 10000 },
        },
        additionalProperties: false,
      },
    },
    async (a, b, _id, r) =>
      service.create(
        a,
        scope(a.organizationId, r.params),
        b as unknown as Parameters<Comments['create']>[2],
      ),
  );
  route(
    'POST',
    base + '/:id/replies',
    {
      params: idParams,
      body: { type: 'object', required: ['body'], properties: reply, additionalProperties: false },
    },
    async (a, b, id, r) =>
      service.reply(
        a,
        scope(a.organizationId, r.params),
        id,
        b as unknown as Parameters<Comments['reply']>[3],
      ),
  );
  route(
    'POST',
    base + '/:id/decision',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['expectedVersion', 'action'],
        properties: {
          expectedVersion: { type: 'integer', minimum: 1 },
          action: { enum: ['resolve', 'reopen', 'accept', 'reject'] },
        },
        additionalProperties: false,
      },
    },
    async (a, b, id, r) =>
      service.decide(
        a,
        scope(a.organizationId, r.params),
        id,
        b as unknown as Parameters<Comments['decide']>[3],
      ),
  );
}
