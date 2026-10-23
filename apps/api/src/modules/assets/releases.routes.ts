import type { FastifyInstance } from 'fastify';
import { Releases, Layouts, type IdentityService, type VisualBibles } from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureReleases(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const s = new Releases(new Layouts(bibles.rights)),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid, id: uuid } },
    base = '/v1/projects/:projectId/releases',
    project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId,
    body = (required: string[], properties: Record<string, unknown>) => ({
      params,
      body: { type: 'object', additionalProperties: false, required, properties },
    });
  route('GET', base, { params }, (a, _b, _id, r) => s.list(a, project(r)));
  route(
    'POST',
    base + '/preflight',
    body(['layoutId', 'profileId', 'market'], {
      layoutId: uuid,
      profileId: uuid,
      market: { type: 'string', minLength: 1, maxLength: 100 },
    }),
    (a, b, _id, r) =>
      s.check(a, project(r), String(b.layoutId), String(b.profileId), String(b.market)),
  );
  route('POST', base + '/build', body(['checkId'], { checkId: uuid }), (a, b, _id, r) =>
    s.build(a, project(r), String(b.checkId)),
  );
  route('GET', base + '/candidates/:id', { params }, (a, _b, id, r) =>
    s.candidate(a, project(r), id),
  );
  route(
    'POST',
    base + '/approve',
    body(['candidateId', 'market', 'operationId', 'artifactHash'], {
      artifactHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      candidateId: uuid,
      market: { type: 'string', minLength: 1, maxLength: 100 },
      operationId: uuid,
    }),
    (a, b, _id, r) =>
      s.approve(
        a,
        project(r),
        String(b.candidateId),
        String(b.market),
        String(b.operationId),
        String(b.artifactHash),
      ),
  );
  route(
    'POST',
    base + '/:id/revoke',
    body(['reason'], { reason: { type: 'string', minLength: 1, maxLength: 2000 } }),
    (a, b, id, r) => s.revoke(a, project(r), id, String(b.reason)),
  );
}
