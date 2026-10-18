import type { FastifyInstance } from 'fastify';
import type { IdentityService, Projects } from '@vega/application';
import { privateRoutes, idParams } from '../../http/private-routes.js';
import { identitySchemas } from '../identity/generated-schemas.js';
export function configureProjects(
  server: FastifyInstance,
  identity: IdentityService,
  projects: Projects,
): void {
  const route = privateRoutes(server, identity);
  route('GET', '/v1/projects', {}, async (actor) => projects.list(actor));
  route('POST', '/v1/projects', { body: identitySchemas.ProjectCreate }, async (actor, body) =>
    projects.create(actor, body as unknown as Parameters<Projects['create']>[1]),
  );
  route('GET', '/v1/projects/:id', { params: idParams }, async (actor, _body, id) =>
    projects.get(actor, id),
  );
  route(
    'PATCH',
    '/v1/projects/:id',
    { params: idParams, body: identitySchemas.ProjectUpdate },
    async (actor, body, id) =>
      projects.update(actor, id, body as unknown as Parameters<Projects['update']>[2]),
  );
  route(
    'POST',
    '/v1/projects/:id/approver',
    { params: idParams, body: identitySchemas.ApproverChange },
    async (actor, body, id) =>
      projects.replaceApprover(
        actor,
        id,
        String(body.userId),
        Number(body.expectedVersion),
        String(body.reason),
      ),
  );
  route(
    'POST',
    '/v1/projects/:id/members',
    { params: idParams, body: identitySchemas.MemberSelect },
    async (actor, body, id) =>
      projects.addMember(actor, id, String(body.userId), Number(body.expectedVersion)),
  );
  route(
    'POST',
    '/v1/projects/:id/members/revoke',
    { params: idParams, body: identitySchemas.MemberSelect },
    async (actor, body, id) =>
      projects.revokeMember(actor, id, String(body.userId), Number(body.expectedVersion)),
  );
  route(
    'POST',
    '/v1/projects/:id/lifecycle',
    { params: idParams, body: identitySchemas.ProjectLifecycle },
    async (actor, body, id) =>
      projects.lifecycle(
        actor,
        id,
        body.action as Parameters<Projects['lifecycle']>[2],
        Number(body.expectedVersion),
      ),
  );
  route(
    'POST',
    '/v1/projects/:id/duplicate',
    { params: idParams, body: identitySchemas.ProjectDuplicate },
    async (actor, body, id) =>
      projects.duplicate(actor, id, String(body.name), String(body.approverUserId)),
  );
}
