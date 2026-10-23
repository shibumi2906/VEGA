import type { FastifyInstance } from 'fastify';
import { EditorialTasks, type IdentityService, type Projects } from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureTasks(
  server: FastifyInstance,
  identity: IdentityService,
  projects: Projects,
) {
  const route = privateRoutes(server, identity),
    tasks = new EditorialTasks(projects),
    notes = tasks.notifications,
    uuid = { type: 'string', format: 'uuid' },
    base = '/v1/projects/:projectId/tasks';
  const p = {
    type: 'object',
    required: ['projectId'],
    properties: { projectId: uuid },
    additionalProperties: false,
  };
  route('GET', base, { params: p }, async (a, _b, _i, r) =>
    tasks.list(a, (r.params as { projectId: string }).projectId),
  );
  route(
    'POST',
    base,
    {
      params: p,
      body: {
        type: 'object',
        required: ['title', 'ownerId', 'priority', 'source'],
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 300 },
          ownerId: uuid,
          dueAt: { type: 'string', format: 'date-time' },
          priority: { enum: ['low', 'normal', 'high'] },
          source: {
            oneOf: [
              {
                type: 'object',
                required: ['revisionId', 'nodeId', 'branchId', 'workId'],
                properties: { revisionId: uuid, nodeId: uuid, branchId: uuid, workId: uuid },
                additionalProperties: false,
              },
              {
                type: 'object',
                required: ['threadId', 'workId'],
                properties: { threadId: uuid, workId: uuid },
                additionalProperties: false,
              },
              {
                type: 'object',
                required: ['checkId', 'issueIndex'],
                properties: { checkId: uuid, issueIndex: { type: 'integer', minimum: 0 } },
                additionalProperties: false,
              },
            ],
          },
        },
        additionalProperties: false,
      },
    },
    async (a, b, _i, r) =>
      tasks.create(
        a,
        (r.params as { projectId: string }).projectId,
        b as unknown as Parameters<EditorialTasks['create']>[2],
      ),
  );
  route(
    'POST',
    base + '/:id/status',
    {
      params: { ...p, required: ['projectId', 'id'], properties: { projectId: uuid, id: uuid } },
      body: {
        type: 'object',
        required: ['expectedVersion', 'status'],
        properties: {
          expectedVersion: { type: 'integer', minimum: 1 },
          status: { enum: ['open', 'done', 'cancelled'] },
        },
        additionalProperties: false,
      },
    },
    async (a, b, id, r) =>
      tasks.update(
        a,
        (r.params as { projectId: string }).projectId,
        id,
        b as unknown as Parameters<EditorialTasks['update']>[3],
      ),
  );
  route('GET', '/v1/notifications', {}, async (a) => notes.list(a));
  route('GET', '/v1/notifications/settings', {}, async (a) => notes.settings(a));
  route(
    'POST',
    '/v1/notifications/settings',
    {
      body: {
        type: 'object',
        required: ['emailEnabled'],
        properties: { emailEnabled: { type: 'boolean' } },
        additionalProperties: false,
      },
    },
    async (a, b) => notes.settings(a, b.emailEnabled as boolean),
  );
  route(
    'POST',
    '/v1/notifications/deliver',
    { body: { type: 'object', additionalProperties: false } },
    async (a) => notes.deliver(a),
  );
  route(
    'POST',
    '/v1/notifications/:id/read',
    {
      params: {
        type: 'object',
        required: ['id'],
        properties: { id: uuid },
        additionalProperties: false,
      },
      body: { type: 'object', additionalProperties: false },
    },
    async (a, _b, id) => notes.read(a, id),
  );
}
