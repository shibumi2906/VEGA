import type { FastifyInstance } from 'fastify';
import {
  Narratives,
  NarrativeProposals,
  NarrativeExports,
  AiService,
  Works,
  type VisualBibles,
  type IdentityService,
} from '@vega/application';
import {
  narrativeTemplate,
  analyzeNarrative,
  type NarrativeGraph,
  type NarrativeExpectation,
} from '@vega/domain';
import { randomUUID } from 'node:crypto';
import { privateRoutes } from '../../http/private-routes.js';
export function configureNarratives(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const service = new Narratives(bibles.rights.uploads.projects),
    ai = new AiService(new Works(service.projects.pool, identity)),
    proposals = new NarrativeProposals(service, ai),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
    idParams = {
      type: 'object',
      required: ['projectId', 'id'],
      properties: { projectId: uuid, id: uuid },
    },
    base = '/v1/projects/:projectId/narratives';
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  const exports = new NarrativeExports(service, bibles);
  route(
    'POST',
    base + '/:id/exports',
    {
      params: idParams,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['format', 'expectations'],
        properties: {
          format: { enum: ['json', 'html', 'pdf'] },
          expectations: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object' } },
        },
      },
    },
    (a, b, id, r) =>
      exports.create(
        a,
        project(r),
        id,
        b.format as string,
        b.expectations as unknown as NarrativeExpectation[],
      ),
  );
  route('GET', base + '/exports/:id', { params: idParams }, async (a, _b, id, r) => {
    const job = await exports.artifacts.jobs.get(a, id);
    if (job.project_id !== project(r)) throw new Error('NARRATIVE_EXPORT_SCOPE');
    return exports.artifacts.get(a, id);
  });
  route('GET', base, { params }, (a, _b, _id, r) => service.list(a, project(r)));
  route(
    'POST',
    base + '/create',
    { params, body: { type: 'object', additionalProperties: false } },
    (a, _b, _id, r) =>
      service.save(a, project(r), { document: narrativeTemplate(randomUUID), expectedVersion: 0 }),
  );
  route('GET', base + '/:id', { params: idParams }, async (a, _b, id, r) => {
    const row = await service.get(a, project(r), id);
    const approved = await service.projects.run(
      a,
      async (c) =>
        !!(
          await c.query(
            'SELECT 1 FROM narrative_approvals WHERE organization_id=$1 AND project_id=$2 AND graph_revision_id=$3',
            [a.organizationId, project(r), id],
          )
        ).rowCount,
    );
    return { ...row, approved };
  });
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
          document: { type: 'object' },
          documentId: uuid,
          expectedVersion: { type: 'integer', minimum: 0 },
        },
      },
    },
    (a, b, _id, r) =>
      service.save(a, project(r), {
        document: b.document as unknown as NarrativeGraph,
        expectedVersion: b.expectedVersion as number,
        ...(b.documentId ? { documentId: b.documentId as string } : {}),
      }),
  );
  route(
    'POST',
    base + '/validate',
    {
      params,
      body: {
        type: 'object',
        required: ['document'],
        additionalProperties: false,
        properties: { document: { type: 'object' } },
      },
    },
    async (a, b, _id, r) => {
      await service.projects.run(a, (c) => service.projects.load(c, a, project(r), 'works.read'));
      return analyzeNarrative(b.document as unknown as NarrativeGraph);
    },
  );
  route(
    'POST',
    base + '/:id/approve',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['hash'],
        additionalProperties: false,
        properties: { hash: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
      },
    },
    (a, b, id, r) => service.approve(a, project(r), id, b.hash as string),
  );
  route(
    'POST',
    base + '/proposals',
    {
      params,
      body: {
        type: 'object',
        required: ['sourceId', 'nodeId', 'brief', 'quoteId'],
        additionalProperties: false,
        properties: {
          sourceId: uuid,
          nodeId: uuid,
          brief: { type: 'string', minLength: 1, maxLength: 1000 },
          quoteId: uuid,
        },
      },
    },
    (a, b, _id, r) =>
      proposals.create(a, project(r), b as unknown as Parameters<NarrativeProposals['create']>[2]),
  );
  route('GET', base + '/proposals/:id', { params: idParams }, (a, _b, id, r) =>
    proposals.get(a, project(r), id),
  );
  route(
    'POST',
    base + '/proposals/:id/accept',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['expectedVersion'],
        additionalProperties: false,
        properties: { expectedVersion: { type: 'integer', minimum: 1 } },
      },
    },
    (a, b, id, r) => proposals.accept(a, project(r), id, b.expectedVersion as number),
  );
  route(
    'POST',
    base + '/proposals/:id/reject',
    { params: idParams, body: { type: 'object', additionalProperties: false } },
    (a, _b, id, r) => proposals.reject(a, project(r), id),
  );
}
