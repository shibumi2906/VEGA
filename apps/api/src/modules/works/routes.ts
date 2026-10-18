import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  WorkingDocuments,
  IdentityError,
  type IdentityService,
  type Works,
} from '@vega/application';
import type { SnapshotNode } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
const uuid = { type: 'string', format: 'uuid' } as const;
const params = {
  type: 'object',
  required: ['projectId', 'workId', 'branchId'],
  properties: { projectId: uuid, workId: uuid, branchId: uuid },
  additionalProperties: false,
};
export function configureWorks(server: FastifyInstance, identity: IdentityService, works: Works) {
  const route = privateRoutes(server, identity);
  const base = '/v1/projects/:projectId/works/:workId/branches/:branchId';
  const scope = (organizationId: string, request: FastifyRequest) => ({
    organizationId,
    ...(request.params as { projectId: string; workId: string; branchId: string }),
  });
  const expected = (request: FastifyRequest) => {
    const header = request.headers['if-match'];
    if (header === undefined) throw new IdentityError(428, 'PRECONDITION_REQUIRED');
    if (typeof header !== 'string' || !/^"head-(empty|[0-9a-f-]{36})"$/.test(header))
      throw new IdentityError(412, 'PRECONDITION_FAILED');
    const id = header.slice(6, -1);
    if (
      id !== 'empty' &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
    )
      throw new IdentityError(412, 'PRECONDITION_FAILED');
    return id === 'empty' ? null : id;
  };
  const documents = new WorkingDocuments(works);
  route('POST', base + '/working-document', { params }, async (actor, _body, _id, request) =>
    documents.open(actor, scope(actor.organizationId, request)),
  );
  route(
    'POST',
    base + '/commands',
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['documentId', 'epoch', 'expectedVersion', 'command'],
        properties: {
          documentId: uuid,
          epoch: uuid,
          expectedVersion: { type: 'integer', minimum: 1 },
          command: {
            type: 'object',
            required: ['type', 'nodeId'],
            properties: {
              type: { enum: ['move', 'update', 'split', 'merge'] },
              nodeId: uuid,
              parentId: uuid,
              position: { type: 'integer', minimum: 0 },
              data: { type: 'object' },
              text: { type: 'string' },
              newId: uuid,
              offset: { type: 'integer', minimum: 0 },
              sourceId: uuid,
            },
            additionalProperties: false,
          },
        },
      },
    },
    async (actor, body, _id, request) =>
      documents.command(
        actor,
        scope(actor.organizationId, request),
        body as unknown as Parameters<WorkingDocuments['command']>[2],
      ),
  );
  route(
    'POST',
    base + '/lifecycle',
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['to', 'expectedVersion', 'revisionId', 'hash', 'reason'],
        properties: {
          to: {
            type: 'string',
            enum: ['working', 'editing', 'approved', 'release_preparation', 'released', 'archived'],
          },
          expectedVersion: { type: 'integer', minimum: 1 },
          revisionId: uuid,
          hash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
        },
      },
    },
    async (actor, body, _id, request) =>
      works.lifecycle(
        actor,
        scope(actor.organizationId, request),
        body as unknown as Parameters<Works['lifecycle']>[2],
      ),
  );
  route('GET', base + '/head', { params }, async (actor, _body, _id, request) =>
    works.head(actor, scope(actor.organizationId, request)),
  );
  route(
    'POST',
    base + '/revisions',
    {
      params,
      body: {
        type: 'object',
        required: ['nodes'],
        properties: {
          nodes: {
            type: 'array',
            minItems: 1,
            maxItems: 10000,
            items: {
              type: 'object',
              required: ['id', 'parentId', 'kind', 'position', 'data'],
              additionalProperties: false,
              properties: {
                id: uuid,
                parentId: { anyOf: [uuid, { type: 'null' }] },
                kind: {
                  type: 'string',
                  enum: ['root', 'scene', 'shot', 'character', 'location', 'beat', 'comment'],
                },
                position: { type: 'integer', minimum: 0 },
                data: { type: 'object' },
                text: { type: 'string' },
              },
            },
          },
        },
        additionalProperties: false,
      },
    },
    async (actor, body, _id, request) =>
      works.save(
        actor,
        scope(actor.organizationId, request),
        expected(request),
        body.nodes as SnapshotNode[],
      ),
  );
  route(
    'POST',
    base + '/restore',
    {
      params,
      body: {
        type: 'object',
        required: ['revisionId'],
        properties: { revisionId: uuid },
        additionalProperties: false,
      },
    },
    async (actor, body, _id, request) =>
      works.save(actor, scope(actor.organizationId, request), expected(request), {
        restore: String(body.revisionId),
      }),
  );
  route(
    'GET',
    base + '/revisions/:revisionId',
    {
      params: {
        ...params,
        required: [...params.required, 'revisionId'],
        properties: { ...params.properties, revisionId: uuid },
      },
    },
    async (actor, _body, _id, request) =>
      works.revision(
        actor,
        scope(actor.organizationId, request),
        (request.params as { revisionId: string }).revisionId,
      ),
  );
  route(
    'GET',
    base + '/diff',
    {
      params,
      querystring: {
        type: 'object',
        required: ['from', 'to'],
        properties: { from: uuid, to: uuid },
        additionalProperties: false,
      },
    },
    async (actor, _body, _id, request) => {
      const q = request.query as { from: string; to: string };
      return works.compare(actor, scope(actor.organizationId, request), q.from, q.to);
    },
  );
}
