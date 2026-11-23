import type { FastifyInstance } from 'fastify';
import {
  Releases,
  Layouts,
  Publications,
  type PublicationRequest,
  type IdentityService,
  type VisualBibles,
} from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureReleases(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const s = new Releases(new Layouts(bibles.rights)),
    publications = new Publications(bibles),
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
  const coordinate = { type: 'integer', minimum: 0, maximum: 16000 };
  route('GET', base + '/publications', { params }, (a, _b, _id, r) =>
    publications.list(a, project(r)),
  );
  route(
    'POST',
    base + '/publications',
    {
      params,
      body: {
        oneOf: [
          body(['kind', 'profileId', 'sourceId', 'coverId'], {
            kind: { const: 'book' },
            profileId: uuid,
            sourceId: uuid,
            coverId: uuid,
          }).body,
          body(['kind', 'profileId', 'pageIds'], {
            kind: { const: 'coloring' },
            profileId: uuid,
            coverId: uuid,
            pageIds: { type: 'array', minItems: 1, maxItems: 24, uniqueItems: true, items: uuid },
            review: { type: 'string', maxLength: 2000 },
          }).body,
          body(['kind', 'profileId', 'sourceId', 'languageLayerId'], {
            kind: { const: 'comic' },
            profileId: uuid,
            sourceId: uuid,
            languageLayerId: { anyOf: [uuid, { type: 'null' }] },
          }).body,
          body(['kind', 'profileId', 'sourceId'], {
            kind: { const: 'image' },
            profileId: uuid,
            sourceId: uuid,
            crop: {
              type: 'object',
              additionalProperties: false,
              required: ['x', 'y', 'width', 'height'],
              properties: { x: coordinate, y: coordinate, width: coordinate, height: coordinate },
            },
          }).body,
        ],
      },
    },
    (actor, input, _id, request) =>
      publications.create(actor, project(request), input as unknown as PublicationRequest),
  );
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
  route(
    'POST',
    base + '/packs',
    body(['releaseIds', 'requestId'], {
      releaseIds: { type: 'array', items: uuid, minItems: 1, maxItems: 8, uniqueItems: true },
      requestId: uuid,
    }),
    (a, b, _id, r) => s.buildPack(a, project(r), b.releaseIds as string[], String(b.requestId)),
  );
  route('GET', base + '/packs/:id', { params }, (a, _b, id, r) => s.packStatus(a, project(r), id));
  route('GET', base + '/packs/:id/download', { params }, (a, _b, id, r) =>
    s.packStatus(a, project(r), id, true),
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
