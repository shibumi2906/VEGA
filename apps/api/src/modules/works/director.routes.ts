import type { FastifyInstance } from 'fastify';
import {
  Director,
  DirectorGeneration,
  DirectorExports,
  AiService,
  directorDraft,
  type IdentityService,
} from '@vega/application';
import { directorDocumentSchema } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureDirector(
  server: FastifyInstance,
  identity: IdentityService,
  director: Director,
) {
  const exports = new DirectorExports(director);
  const generation = new DirectorGeneration(new AiService(director.works));
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = {
      type: 'object',
      required: ['projectId', 'workId', 'branchId'],
      additionalProperties: false,
      properties: { projectId: uuid, workId: uuid, branchId: uuid },
    },
    base = '/v1/projects/:projectId/works/:workId/branches/:branchId/director';
  const scope = (a: { organizationId: string }, r: { params: unknown }) => ({
    ...(r.params as { projectId: string; workId: string; branchId: string }),
    organizationId: a.organizationId,
  });
  route('GET', base, { params }, (a, _b, _id, r) => director.get(a, scope(a, r)));
  route(
    'POST',
    base,
    {
      params,
      body: {
        type: 'object',
        required: ['document', 'expectedVersion'],
        additionalProperties: false,
        properties: {
          document: directorDocumentSchema,
          expectedVersion: { type: 'integer', minimum: 0 },
        },
      },
    },
    (a, b, _id, r) =>
      director.save(
        a,
        scope(a, r),
        b.document as Parameters<Director['save']>[2],
        b.expectedVersion as number,
      ),
  );
  route(
    'POST',
    base + '/draft',
    {
      params,
      body: {
        type: 'object',
        required: ['revisionId'],
        additionalProperties: false,
        properties: { revisionId: uuid },
      },
    },
    async (a, b, _id, r) => {
      const s = scope(a, r),
        source = await director.works.revision(a, s, b.revisionId as string);
      return {
        document: directorDraft({ ...s, revisionId: source.id, hash: source.hash }, source.nodes),
        version: 0,
      };
    },
  );
  route('GET', base + '/permissions', { params }, async (a, _b, _id, r) =>
    director.works.projects.run(a, async (c) => {
      await director.works.authorize(c, a, scope(a, r));
      try {
        await director.works.authorize(c, a, scope(a, r), true);
        return { canEdit: true };
      } catch {
        return { canEdit: false };
      }
    }),
  );
  route(
    'POST',
    base + '/generate',
    {
      params,
      body: {
        type: 'object',
        required: ['revisionId'],
        additionalProperties: false,
        properties: { revisionId: uuid },
      },
    },
    (a, b, _id, r) => generation.create(a, scope(a, r), b.revisionId as string),
  );
  route('GET', base + '/proposals', { params }, (a, _b, _id, r) =>
    director.works.projects.run(a, async (c) => {
      const s = scope(a, r);
      await director.works.authorize(c, a, s);
      return {
        items: (
          await c.query(
            'SELECT p.job_id,p.decision,j.state FROM director_proposals p JOIN jobs j ON j.id=p.job_id WHERE p.organization_id=$1 AND p.project_id=$2 AND p.work_id=$3 AND p.branch_id=$4 ORDER BY j.created_at DESC LIMIT 50',
            [a.organizationId, s.projectId, s.workId, s.branchId],
          )
        ).rows,
      };
    }),
  );
  const proposalParams = {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: uuid },
  };
  route('GET', '/v1/director/proposals/:id', { params: proposalParams }, (a, _b, id) =>
    generation.compare(a, id),
  );
  route(
    'POST',
    '/v1/director/proposals/:id/decision',
    {
      params: proposalParams,
      body: {
        type: 'object',
        required: ['decision'],
        additionalProperties: false,
        properties: { decision: { enum: ['accepted', 'rejected'] } },
      },
    },
    (a, b, id) => generation.decide(a, id, b.decision as 'accepted' | 'rejected'),
  );
  route(
    'POST',
    base + '/exports',
    {
      params,
      body: {
        type: 'object',
        required: ['revisionId', 'format'],
        additionalProperties: false,
        properties: { revisionId: uuid, format: { enum: ['docx', 'pdf', 'json', 'csv'] } },
      },
    },
    (a, b, _id, r) => exports.create(a, scope(a, r), b.revisionId as string, b.format as string),
  );
  route('GET', '/v1/director/exports/:id', { params: proposalParams }, (a, _b, id) =>
    exports.get(a, id),
  );
}
