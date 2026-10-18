import type { FastifyInstance } from 'fastify';
import type { AccessService, Actor, IdentityService } from '@vega/application';
import { actions, type Action } from '@vega/domain';
import { privateRoutes, idParams } from '../../http/private-routes.js';

export const grantBody = {
  type: 'object',
  additionalProperties: false,
  required: ['principalKind', 'principalId', 'action', 'effect'],
  properties: {
    principalKind: { type: 'string', enum: ['user', 'service'] },
    principalId: { type: 'string', format: 'uuid' },
    action: { type: 'string', enum: actions },
    effect: { type: 'string', enum: ['allow', 'deny'] },
    projectId: { type: 'string', format: 'uuid' },
    workId: { type: 'string', format: 'uuid' },
    module: { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,63}$' },
    expiresAt: { type: 'string', format: 'date-time' },
  },
} as const;
export function configureAccess(
  server: FastifyInstance,
  identity: IdentityService,
  access: AccessService,
): void {
  const route = privateRoutes(server, identity);
  route('GET', '/v1/access/grants', {}, async (actor) => ({ items: await access.list(actor) }));
  route('POST', '/v1/access/grants', { body: grantBody }, async (actor: Actor, body) =>
    access.create(actor, {
      principalKind: body.principalKind as 'user' | 'service',
      principalId: String(body.principalId),
      action: body.action as Action,
      effect: body.effect as 'allow' | 'deny',
      scope: {
        ...(body.projectId ? { projectId: String(body.projectId) } : {}),
        ...(body.workId ? { workId: String(body.workId) } : {}),
        ...(body.module ? { module: String(body.module) } : {}),
      },
      expiresAt: body.expiresAt ? new Date(String(body.expiresAt)) : null,
    }),
  );
  route('DELETE', '/v1/access/grants/:id', { params: idParams }, async (actor, _body, id) =>
    access.revoke(actor, id),
  );
}
