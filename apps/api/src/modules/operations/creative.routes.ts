import type { FastifyInstance } from 'fastify';
import type { CreativeStudio, IdentityService } from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
import { creativeFormats } from '@vega/domain';
import { CreativeSources } from '@vega/application';
export function configureCreative(
  server: FastifyInstance,
  identity: IdentityService,
  studio: CreativeStudio,
) {
  const route = privateRoutes(server, identity);
  const uuid = { type: 'string', format: 'uuid' };
  const params = {
    type: 'object',
    required: ['projectId'],
    properties: { projectId: uuid },
    additionalProperties: false,
  };
  const requestParams = {
    type: 'object',
    required: ['projectId', 'id'],
    properties: { projectId: uuid, id: uuid },
    additionalProperties: false,
  };
  const base = '/v1/projects/:projectId/creative';
  const sources = new CreativeSources(studio.works.projects);
  route(
    'POST',
    base + '/sources/extract',
    {
      params,
      body: {
        type: 'object',
        required: ['filename', 'base64'],
        additionalProperties: false,
        properties: {
          filename: { type: 'string', minLength: 1, maxLength: 255 },
          base64: { type: 'string', minLength: 1, maxLength: 22369624 },
          encoding: { enum: ['utf-8', 'utf-16le', 'windows-1251'] },
        },
      },
    },
    (actor, body, _id, request) =>
      sources.extract(
        actor,
        (request.params as { projectId: string }).projectId,
        body.filename as string,
        body.base64 as string,
        body.encoding as string | undefined,
      ),
    24 * 1024 * 1024,
  );
  route('GET', base, { params }, (actor, _body, _id, request) =>
    studio.info(actor, (request.params as { projectId: string }).projectId),
  );
  route(
    'POST',
    base,
    {
      params,
      body: {
        type: 'object',
        required: ['requestKey', 'input'],
        additionalProperties: false,
        properties: {
          requestKey: uuid,
          input: {
            type: 'object',
            required: ['topic', 'formats'],
            additionalProperties: false,
            properties: {
              topic: { type: 'string', minLength: 1, maxLength: 20000 },
              formats: {
                type: 'array',
                minItems: 1,
                maxItems: 6,
                uniqueItems: true,
                items: { enum: creativeFormats.map((f) => f.id) },
              },
              locale: { type: 'string', maxLength: 20 },
              style: { type: 'string', minLength: 1, maxLength: 2000 },
              audience: { type: 'string', minLength: 1, maxLength: 2000 },
              goal: { type: 'string', minLength: 1, maxLength: 2000 },
              durationSeconds: { type: 'integer', minimum: 5, maximum: 3600 },
              sourceText: { type: 'string', maxLength: 50000 },
              formatRequirements: {
                type: 'object',
                additionalProperties: false,
                properties: Object.fromEntries(
                  creativeFormats.map((f) => [
                    f.id,
                    { type: 'string', minLength: 1, maxLength: 2000 },
                  ]),
                ),
              },
            },
          },
        },
      },
    },
    async (actor, body, _id, request) => {
      const projectId = (request.params as { projectId: string }).projectId;
      const result = await studio.start(actor, projectId, body.requestKey as string, body.input);
      studio.dispatch(actor, projectId, result.id);
      return result;
    },
  );
  route('GET', base + '/:id', { params: requestParams }, (actor, _body, id, request) =>
    studio.get(actor, (request.params as { projectId: string }).projectId, id),
  );
  route(
    'POST',
    base + '/:id/resume',
    {
      params: requestParams,
      body: { type: 'object', additionalProperties: false, properties: {} },
    },
    async (actor, _body, id, request) => {
      const projectId = (request.params as { projectId: string }).projectId;
      await studio.works.projects.run(actor, async (c) => {
        await studio.works.projects.loadActive(c, actor, projectId, 'ai.run');
        await studio.works.projects.load(c, actor, projectId, 'works.write');
      });
      return studio.resume(actor, projectId, id);
    },
  );
  const artifactParams = {
    type: 'object',
    required: ['projectId', 'id', 'workId'],
    properties: { projectId: uuid, id: uuid, workId: uuid },
    additionalProperties: false,
  };
  route(
    'POST',
    base + '/:id/artifacts/:workId',
    {
      params: artifactParams,
      body: {
        type: 'object',
        required: ['expectedRevision', 'text'],
        additionalProperties: false,
        properties: {
          expectedRevision: uuid,
          text: { type: 'string', minLength: 1, maxLength: 300000 },
        },
      },
    },
    (actor, body, id, request) => {
      const p = request.params as { projectId: string; workId: string };
      return studio.save(
        actor,
        p.projectId,
        id,
        p.workId,
        body.expectedRevision as string,
        body.text as string,
      );
    },
  );
  route(
    'GET',
    base + '/:id/artifacts/:workId/export',
    { params: artifactParams },
    (actor, _body, id, request) => {
      const p = request.params as { projectId: string; workId: string };
      return studio.export(actor, p.projectId, id, p.workId);
    },
  );
  server.addHook('preClose', async () => {
    await studio.settle();
  });
}
