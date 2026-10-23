import type { FastifyInstance } from 'fastify';
import {
  Search,
  Reports,
  Releases,
  Layouts,
  ImageSearch,
  Works,
  type SearchFilter,
  type IdentityService,
  type VisualBibles,
} from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureSearch(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const s = new Search(new Works(bibles.projects.pool, identity)),
    images = new ImageSearch(bibles.rights),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' };
  route(
    'GET',
    '/v1/search',
    {
      querystring: {
        type: 'object',
        additionalProperties: false,
        required: ['q'],
        properties: {
          q: { type: 'string', minLength: 1, maxLength: 300 },
          projectId: uuid,
          kind: { type: 'string' },
          locale: { type: 'string' },
          state: { type: 'string' },
          authorId: uuid,
          after: { type: 'string' },
          before: { type: 'string' },
          offset: { type: 'string', pattern: '^[0-9]{1,8}$' },
          limit: { type: 'string', pattern: '^([1-9]|[1-9][0-9]|100)$' },
          mode: { enum: ['text', 'semantic'] },
        },
      },
    },
    (a, _b, _id, r) => {
      const { q, ...raw } = r.query as Record<string, string>;
      const f = {
        ...raw,
        offset: raw.offset === undefined ? undefined : Number(raw.offset),
        limit: raw.limit === undefined ? undefined : Number(raw.limit),
      } as SearchFilter;
      return s.query(a, q!, f);
    },
  );
  const params = { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
    project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;

  const reports = new Reports(new Releases(new Layouts(bibles.rights))),
    reportParams = {
      type: 'object',
      required: ['projectId', 'type'],
      properties: {
        projectId: uuid,
        type: {
          enum: [
            'tasks',
            'releases',
            'impact',
            'rights',
            'continuity',
            'imports',
            'audit',
            'costs',
          ],
        },
      },
    };
  route(
    'GET',
    '/v1/projects/:projectId/reports/:type',
    {
      params: reportParams,
      querystring: {
        type: 'object',
        additionalProperties: false,
        properties: {
          offset: { type: 'string', pattern: '^[0-9]{1,8}$' },
          limit: { type: 'string', pattern: '^([1-9]|[1-9][0-9]|100)$' },
          format: { enum: ['json', 'csv'] },
        },
      },
    },
    (a, _b, _id, r) => {
      const p = r.params as { projectId: string; type: string },
        q = r.query as { offset?: string; limit?: string; format?: string };
      return q.format === 'csv'
        ? reports.csv(a, p.projectId, p.type, Number(q.offset ?? 0), Number(q.limit ?? 50))
        : reports.get(a, p.projectId, p.type, Number(q.offset ?? 0), Number(q.limit ?? 50));
    },
  );
  route(
    'GET',
    '/v1/search/source',
    {
      querystring: {
        type: 'object',
        additionalProperties: false,
        required: ['projectId', 'workId', 'branchId', 'revisionId', 'nodeId'],
        properties: {
          projectId: uuid,
          workId: uuid,
          branchId: uuid,
          revisionId: uuid,
          nodeId: uuid,
        },
      },
    },
    async (a, _b, _id, r) => {
      const p = r.query as {
        projectId: string;
        workId: string;
        branchId: string;
        revisionId: string;
        nodeId: string;
      };
      return s.works.projects.run(a, async (c) => {
        const scope = {
          organizationId: a.organizationId,
          projectId: p.projectId,
          workId: p.workId,
          branchId: p.branchId,
        };
        await s.works.authorize(c, a, scope);
        const rev = await s.works.read(c, scope, p.revisionId);
        return {
          revisionId: rev.id,
          sourceHash: rev.hash,
          node: rev.nodes.find((n) => n.id === p.nodeId) ?? null,
        };
      });
    },
  );

  route(
    'POST',
    '/v1/projects/:projectId/search/rebuild',
    { params, body: { type: 'object', additionalProperties: false, properties: {} } },
    (a, _b, _id, r) => s.rebuild(a, project(r)),
  );
  route(
    'POST',
    '/v1/projects/:projectId/search/images',
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['sourceId'],
        properties: { sourceId: uuid },
      },
    },
    (a, b, _id, r) => images.query(a, project(r), String(b.sourceId)),
  );
}
