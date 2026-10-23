import type { FastifyInstance } from 'fastify';
import {
  Layouts,
  LayoutExports,
  Localization,
  type IdentityService,
  type VisualBibles,
} from '@vega/application';
import type { LayoutDocument } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureLayouts(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const service = new Layouts(bibles.rights),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid, id: uuid } },
    base = '/v1/projects/:projectId/layouts';
  const body = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
      type: 'object',
      additionalProperties: false,
      required,
      properties,
    }),
    project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  route('GET', base, { params }, (a, _b, _id, r) => service.list(a, project(r)));
  const exports = new LayoutExports(service, bibles);
  route(
    'POST',
    base + '/:id/exports',
    { params, body: body({ format: { enum: ['pdf', 'json'] } }) },
    (a, b, id, r) => exports.create(a, project(r), id, b.format as string),
  );
  route('GET', base + '/exports/:id', { params }, async (a, _b, id, r) => {
    const job = await exports.artifacts.jobs.get(a, id);
    if (job.project_id !== project(r)) throw new Error('LAYOUT_EXPORT_SCOPE');
    return exports.artifacts.get(a, id);
  });
  route(
    'POST',
    base + '/:id/approve-spread',
    { params, body: body({ spreadId: uuid, hash: { type: 'string', pattern: '^[a-f0-9]{64}$' } }) },
    (a, b, id, r) =>
      service.approveSpread(a, project(r), id, b.spreadId as string, b.hash as string),
  );
  route('GET', base + '/sources', { params }, (a, _b, _id, r) =>
    new Localization(service.works).candidates(a, project(r)),
  );
  route('GET', base + '/:id', { params }, (a, _b, id, r) => service.get(a, project(r), id));
  route(
    'POST',
    base,
    {
      params,
      body: body(
        {
          document: { type: 'object' },
          documentId: uuid,
          expectedVersion: { type: 'integer', minimum: 0 },
          lockToken: uuid,
        },
        ['document', 'expectedVersion'],
      ),
    },
    (a, b, _id, r) =>
      service.save(
        a,
        project(r),
        b as unknown as {
          document: LayoutDocument;
          documentId?: string;
          expectedVersion: number;
          lockToken?: string;
        },
      ),
  );
  route(
    'POST',
    base + '/:id/lock',
    {
      params,
      body: body({ action: { enum: ['acquire', 'renew', 'release'] }, token: uuid }, ['action']),
    },
    (a, b, id, r) =>
      service.lock(
        a,
        project(r),
        id,
        b.action as 'acquire' | 'renew' | 'release',
        b.token as string | undefined,
      ),
  );
  route(
    'POST',
    base + '/:id/spread-lock',
    { params, body: body({ spreadId: uuid, locked: { type: 'boolean' }, lockToken: uuid }) },
    (a, b, id, r) =>
      service.spreadLock(
        a,
        project(r),
        id,
        b.spreadId as string,
        b.locked as boolean,
        b.lockToken as string,
      ),
  );
}
