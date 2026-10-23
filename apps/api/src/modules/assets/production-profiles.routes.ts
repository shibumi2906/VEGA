import { configureDistribution } from './distribution.routes.js';
import { configurePortability } from './portability.routes.js';
import { configureSearch } from './search.routes.js';
import { configureReleases } from './releases.routes.js';
import type { FastifyInstance } from 'fastify';
import { ProductionProfiles, type IdentityService, type VisualBibles } from '@vega/application';
import type { ProductionProfile } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureProductionProfiles(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  configureReleases(server, identity, bibles);
  configureSearch(server, identity, bibles);
  configurePortability(server, identity, bibles);
  configureDistribution(server, identity, bibles);
  const service = new ProductionProfiles(bibles.rights),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid, id: uuid } },
    base = '/v1/projects/:projectId/production-profiles',
    project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  route('GET', base, { params }, (a, _b, _id, r) => service.list(a, project(r)));
  route('GET', base + '/:id', { params }, (a, _b, id, r) => service.get(a, project(r), id));
  route(
    'POST',
    base,
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['document', 'expectedVersion'],
        properties: {
          document: { type: 'object' },
          profileId: uuid,
          expectedVersion: { type: 'integer', minimum: 0 },
        },
      },
    },
    (a, b, _id, r) =>
      service.save(
        a,
        project(r),
        b as unknown as {
          document: ProductionProfile;
          profileId?: string;
          expectedVersion: number;
        },
      ),
  );
}
