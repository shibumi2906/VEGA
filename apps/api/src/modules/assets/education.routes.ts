import type { FastifyInstance } from 'fastify';
import {
  Education,
  EducationExports,
  EducationGeneration,
  AiService,
  Works,
  validateEducationPackage,
  type VisualBibles,
  type IdentityService,
} from '@vega/application';
import { educationTemplate, type LearnerDocument, type TeacherKey } from '@vega/domain';
import { randomUUID } from 'node:crypto';
import { privateRoutes } from '../../http/private-routes.js';
export function configureEducation(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const service = new Education(bibles.rights),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
    idParams = {
      type: 'object',
      required: ['projectId', 'id'],
      properties: { projectId: uuid, id: uuid },
    },
    base = '/v1/projects/:projectId/education';
  const generation = new EducationGeneration(
    service,
    new AiService(new Works(service.projects.pool, identity)),
  );
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  const exports = new EducationExports(service);
  route(
    'POST',
    base + '/:id/exports',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['audience', 'format'],
        additionalProperties: false,
        properties: {
          audience: { enum: ['learner', 'teacher'] },
          format: { enum: ['docx', 'pdf', 'json'] },
        },
      },
    },
    (a, b, id, r) =>
      exports.create(a, project(r), id, b.audience as 'learner' | 'teacher', b.format as string),
  );
  route('GET', base + '/exports/:id', { params: idParams }, async (a, _b, id, r) => {
    const job = await exports.artifacts.jobs.get(a, id);
    if (job.project_id !== project(r)) throw new Error('EDUCATION_EXPORT_SCOPE_INVALID');
    return exports.artifacts.get(a, id);
  });
  route(
    'POST',
    base + '/generation',
    {
      params,
      body: {
        type: 'object',
        required: ['learnerRevisionId', 'quoteId', 'audience'],
        additionalProperties: false,
        properties: {
          learnerRevisionId: uuid,
          quoteId: uuid,
          audience: { enum: ['learner', 'teacher'] },
        },
      },
    },
    (a, b, _id, r) =>
      generation.create(
        a,
        project(r),
        b as unknown as Parameters<EducationGeneration['create']>[2],
      ),
  );
  route('GET', base + '/generation/:id', { params: idParams }, async (a, _b, id, r) => {
    const p = await generation.get(a, id);
    if (p.project_id !== project(r)) throw new Error('EDUCATION_JOB_SCOPE_INVALID');
    return p;
  });
  route(
    'POST',
    base + '/validate',
    {
      params,
      body: {
        type: 'object',
        required: ['learner', 'key', 'learnerRevisionId', 'learnerHash'],
        additionalProperties: false,
        properties: {
          learner: { type: 'object' },
          key: { type: 'object' },
          learnerRevisionId: uuid,
          learnerHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        },
      },
    },
    async (a, b, _id, r) => {
      await service.projects.run(a, (c) =>
        service.projects.load(c, a, project(r), 'works.approve'),
      );
      return {
        issues: validateEducationPackage(
          b.learner as unknown as LearnerDocument,
          b.key as unknown as TeacherKey,
          b.learnerRevisionId as string,
          b.learnerHash as string,
        ),
      };
    },
  );
  route('GET', base, { params }, (a, _b, _id, r) => service.list(a, project(r)));
  route(
    'POST',
    base + '/create',
    { params, body: { type: 'object', additionalProperties: false } },
    (a, _b, _id, r) =>
      service.save(a, project(r), { document: educationTemplate(randomUUID), expectedVersion: 0 }),
  );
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
          documentId: uuid,
          expectedVersion: { type: 'integer', minimum: 0 },
        },
      },
    },
    (a, b, _id, r) =>
      service.save(a, project(r), {
        document: b.document as unknown as LearnerDocument,
        ...(b.documentId ? { documentId: b.documentId as string } : {}),
        expectedVersion: b.expectedVersion as number,
      }),
  );
  route('GET', base + '/:id', { params: idParams }, (a, _b, id, r) =>
    service.get(a, project(r), id),
  );
  route(
    'POST',
    base + '/keys',
    {
      params,
      body: {
        type: 'object',
        required: ['document'],
        additionalProperties: false,
        properties: { document: { type: 'object' } },
      },
    },
    (a, b, _id, r) => service.saveKey(a, project(r), b.document as unknown as TeacherKey),
  );
  route('GET', base + '/keys/:id', { params: idParams }, (a, _b, id, r) =>
    service.getKey(a, project(r), id),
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
  route('GET', base + '/:id/artifact', { params: idParams }, (a, _b, id, r) =>
    service.artifact(a, project(r), id, 'learner'),
  );
  route('GET', base + '/keys/:id/artifact', { params: idParams }, (a, _b, id, r) =>
    service.artifact(a, project(r), id, 'teacher'),
  );
}
