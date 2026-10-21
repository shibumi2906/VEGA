import type { FastifyInstance } from 'fastify';
import {
  RevisionHistory,
  BranchMerge,
  ScreenplayTools,
  Production,
  ScreenplayCommands,
  type Collaboration,
  type IdentityService,
} from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureSyncRoutes(
  server: FastifyInstance,
  identity: IdentityService,
  service: Collaboration,
) {
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' };
  const base = '/v1/projects/:projectId/works/:workId/branches/:branchId';
  const params = {
    type: 'object',
    required: ['projectId', 'workId', 'branchId'],
    properties: { projectId: uuid, workId: uuid, branchId: uuid },
    additionalProperties: false,
  };
  const scope = (organizationId: string, value: unknown) => ({
    organizationId,
    ...(value as { projectId: string; workId: string; branchId: string }),
  });
  const history = new RevisionHistory(service.works);
  const merge = new BranchMerge(service.works);
  route('GET', base + '/branches', { params }, async (a, _b, _id, r) =>
    merge.branches(a, scope(a.organizationId, r.params)),
  );
  route(
    'POST',
    base + '/fork',
    {
      params,
      body: {
        type: 'object',
        required: ['name', 'revisionId'],
        properties: { name: { type: 'string', minLength: 1, maxLength: 100 }, revisionId: uuid },
        additionalProperties: false,
      },
    },
    async (a, b, _id, r) =>
      merge.fork(
        a,
        scope(a.organizationId, r.params),
        b as unknown as Parameters<BranchMerge['fork']>[2],
      ),
  );
  for (const operation of ['preview', 'commit'] as const) {
    route(
      'POST',
      base + '/merge-' + operation,
      {
        params,
        body: {
          type: 'object',
          required: ['sourceBranchId', 'choices', ...(operation === 'commit' ? ['token'] : [])],
          properties: {
            sourceBranchId: uuid,
            choices: {
              type: 'object',
              maxProperties: 10000,
              additionalProperties: { enum: ['target', 'source'] },
            },
            ...(operation === 'commit'
              ? { token: { type: 'string', pattern: '^[a-f0-9]{64}$' } }
              : {}),
          },
          additionalProperties: false,
        },
      },
      async (a, b, _id, r) =>
        operation === 'preview'
          ? merge.preview(
              a,
              scope(a.organizationId, r.params),
              b as unknown as Parameters<BranchMerge['preview']>[2],
            )
          : merge.commit(
              a,
              scope(a.organizationId, r.params),
              b as unknown as Parameters<BranchMerge['commit']>[2],
            ),
    );
  }
  route(
    'GET',
    base + '/history',
    {
      params,
      querystring: { type: 'object', properties: { cursor: uuid }, additionalProperties: false },
    },
    async (a, _b, _id, r) =>
      history.list(a, scope(a.organizationId, r.params), (r.query as { cursor?: string }).cursor),
  );
  route(
    'GET',
    base + '/restore-preview',
    {
      params,
      querystring: {
        type: 'object',
        required: ['revisionId'],
        properties: { revisionId: uuid },
        additionalProperties: false,
      },
    },
    async (a, _b, _id, r) =>
      history.preview(
        a,
        scope(a.organizationId, r.params),
        (r.query as { revisionId: string }).revisionId,
      ),
  );
  route(
    'POST',
    base + '/restore-confirm',
    {
      params,
      body: {
        type: 'object',
        required: ['revisionId', 'expectedHead', 'expectedVersion'],
        properties: {
          revisionId: uuid,
          expectedHead: { anyOf: [uuid, { type: 'null' }] },
          expectedVersion: { type: 'integer', minimum: 1 },
        },
        additionalProperties: false,
      },
    },
    async (a, b, _id, r) =>
      history.restore(
        a,
        scope(a.organizationId, r.params),
        b as unknown as Parameters<RevisionHistory['restore']>[2],
      ),
  );
  const searchProperties = {
    documentId: uuid,
    epoch: uuid,
    query: { type: 'string', minLength: 1, maxLength: 500 },
    replacement: { type: 'string', maxLength: 10000 },
    blockType: { type: 'string', maxLength: 50 },
  };
  const tools = new ScreenplayTools(service);
  route(
    'POST',
    base + '/replace-preview',
    {
      params,
      body: {
        type: 'object',
        required: ['documentId', 'epoch', 'query', 'replacement'],
        properties: searchProperties,
        additionalProperties: false,
      },
    },
    async (a, b, _id, r) =>
      tools.preview(
        a,
        scope(a.organizationId, r.params),
        b as unknown as Parameters<ScreenplayTools['preview']>[2],
      ),
  );
  route(
    'POST',
    base + '/replace',
    {
      params,
      body: {
        type: 'object',
        required: ['documentId', 'epoch', 'query', 'replacement', 'sequence', 'previewHash'],
        properties: {
          ...searchProperties,
          sequence: { type: 'integer', minimum: 0 },
          previewHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        },
        additionalProperties: false,
      },
    },
    async (a, b, _id, r) =>
      tools.replace(
        a,
        scope(a.organizationId, r.params),
        b as unknown as Parameters<ScreenplayTools['replace']>[2],
      ),
  );
  route(
    'GET',
    base + '/screenplay-report',
    {
      params,
      querystring: {
        type: 'object',
        required: ['revisionId'],
        properties: { revisionId: uuid },
        additionalProperties: false,
      },
    },
    async (a, _b, _id, r) =>
      tools.report(
        a,
        scope(a.organizationId, r.params),
        (r.query as { revisionId: string }).revisionId,
      ),
  );
  route('GET', base + '/production', { params }, async (a, _b, _id, r) =>
    new Production(service.works).list(a, scope(a.organizationId, r.params)),
  );
  route(
    'POST',
    base + '/production',
    {
      params,
      body: {
        type: 'object',
        required: ['revisionId', 'label', 'date', 'color'],
        properties: {
          revisionId: uuid,
          label: { type: 'string', minLength: 1, maxLength: 100 },
          date: { type: 'string', format: 'date' },
          color: { enum: ['white', 'blue', 'pink', 'yellow', 'green'] },
        },
        additionalProperties: false,
      },
    },
    async (a, b, _id, r) =>
      new Production(service.works).create(
        a,
        scope(a.organizationId, r.params),
        b as unknown as Parameters<Production['create']>[2],
      ),
  );
  route(
    'POST',
    base + '/scene-commands',
    {
      params,
      body: {
        type: 'object',
        required: ['documentId', 'epoch', 'expectedVersion', 'sequence', 'command'],
        properties: {
          documentId: uuid,
          epoch: uuid,
          expectedVersion: { type: 'integer', minimum: 1 },
          sequence: { type: 'integer', minimum: 0 },
          command: {
            oneOf: [
              {
                type: 'object',
                required: ['type', 'nodeId', 'beforeId'],
                properties: {
                  type: { const: 'moveScene' },
                  nodeId: uuid,
                  beforeId: { anyOf: [uuid, { type: 'null' }] },
                },
                additionalProperties: false,
              },
              {
                type: 'object',
                required: ['type', 'nodeId', 'atId', 'newId', 'heading'],
                properties: {
                  type: { const: 'splitScene' },
                  nodeId: uuid,
                  atId: uuid,
                  newId: uuid,
                  heading: { type: 'string', minLength: 1, maxLength: 300 },
                },
                additionalProperties: false,
              },
              {
                type: 'object',
                required: ['type', 'nodeId', 'sourceId'],
                properties: { type: { const: 'mergeScene' }, nodeId: uuid, sourceId: uuid },
                additionalProperties: false,
              },
              {
                type: 'object',
                required: ['type', 'nodeId', 'blockType'],
                properties: {
                  type: { const: 'blockType' },
                  nodeId: uuid,
                  blockType: { type: 'string', maxLength: 50 },
                },
                additionalProperties: false,
              },
              {
                type: 'object',
                required: ['type', 'commandId'],
                properties: { type: { const: 'undo' }, commandId: uuid },
                additionalProperties: false,
              },
            ],
          },
        },
        additionalProperties: false,
      },
    },
    async (actor, body, _id, request) =>
      new ScreenplayCommands(service).apply(
        actor,
        {
          organizationId: actor.organizationId,
          ...(request.params as { projectId: string; workId: string; branchId: string }),
        },
        body as unknown as Parameters<ScreenplayCommands['apply']>[2],
      ),
  );
  route(
    'POST',
    base + '/snapshot-barrier',
    {
      params,
      body: {
        type: 'object',
        required: ['documentId', 'epoch', 'sequence', 'expectedHead'],
        properties: {
          documentId: uuid,
          epoch: uuid,
          sequence: { type: 'integer', minimum: 0 },
          expectedHead: { anyOf: [uuid, { type: 'null' }] },
        },
        additionalProperties: false,
      },
    },
    async (actor, body, _id, request) =>
      service.snapshot(
        actor,
        {
          organizationId: actor.organizationId,
          ...(request.params as { projectId: string; workId: string; branchId: string }),
        },
        body as unknown as Parameters<Collaboration['snapshot']>[2],
      ),
  );
}
