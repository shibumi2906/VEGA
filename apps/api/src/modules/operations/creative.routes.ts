import type { FastifyInstance } from 'fastify';
import type { CreativeStudio, IdentityService } from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
import {
  creativeFormats,
  type MemoryPayload,
  type MemoryEntry,
  type Refinement,
} from '@vega/domain';
import { CreativeSources } from '@vega/application';
import { configureNative } from './native.routes.js';
export function configureCreative(
  server: FastifyInstance,
  identity: IdentityService,
  studio: CreativeStudio,
) {
  configureNative(server, identity, studio);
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
  const creativeInputSchema = {
    type: 'object',
    required: ['topic', 'formats'],
    additionalProperties: false,
    properties: {
      taskKind: { enum: ['single', 'serial'] },
      serial: {
        type: 'object',
        additionalProperties: false,
        required: ['seriesId', 'branch', 'season', 'episode', 'storyTime'],
        properties: {
          seriesId: uuid,
          branch: { type: 'string', minLength: 1, maxLength: 80 },
          season: { type: 'integer', minimum: 1, maximum: 999 },
          episode: { type: 'integer', minimum: 1, maximum: 9999 },
          storyTime: { type: 'integer' },
        },
      },
      useExperience: { type: 'boolean' },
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
          creativeFormats.map((f) => [f.id, { type: 'string', minLength: 1, maxLength: 2000 }]),
        ),
      },
      formatPreferences: {
        type: 'object',
        additionalProperties: false,
        properties: Object.fromEntries(
          creativeFormats.map((f) => [
            f.id,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                audience: { type: 'string', minLength: 1, maxLength: 2000 },
                goal: { type: 'string', minLength: 1, maxLength: 2000 },
                style: { type: 'string', minLength: 1, maxLength: 2000 },
                durationSeconds: { type: 'integer', minimum: 5, maximum: 3600 },
              },
            },
          ]),
        ),
      },
    },
  };
  const base = '/v1/projects/:projectId/creative';
  const sources = new CreativeSources(studio.works.projects);
  route('GET', base + '/series', { params }, (actor, _b, _id, r) =>
    studio.memory.series(actor, (r.params as { projectId: string }).projectId),
  );
  route(
    'POST',
    base + '/series',
    {
      params,
      body: {
        type: 'object',
        required: ['name'],
        additionalProperties: false,
        properties: { name: { type: 'string', minLength: 1, maxLength: 200 } },
      },
    },
    (actor, b, _id, r) =>
      studio.memory.series(actor, (r.params as { projectId: string }).projectId, b.name as string),
  );
  route('GET', base + '/memory', { params }, (actor, _b, _id, r) =>
    studio.memory.list(actor, (r.params as { projectId: string }).projectId),
  );
  route('GET', base + '/memory/shared', { params }, (actor, _b, _id, r) =>
    studio.memory.shared(actor, (r.params as { projectId: string }).projectId),
  );
  route(
    'POST',
    base + '/memory/import',
    {
      params,
      body: {
        type: 'object',
        required: ['sourceProjectId', 'memoryId'],
        additionalProperties: false,
        properties: { sourceProjectId: uuid, memoryId: uuid },
      },
    },
    (actor, b, _id, r) =>
      studio.memory.importLesson(
        actor,
        (r.params as { projectId: string }).projectId,
        b.sourceProjectId as string,
        b.memoryId as string,
      ),
  );
  route(
    'POST',
    base + '/memory',
    {
      params,
      body: {
        type: 'object',
        required: ['status', 'payload'],
        additionalProperties: false,
        properties: {
          id: uuid,
          expectedVersion: { type: 'integer', minimum: 1 },
          status: { enum: ['proposed', 'active', 'rejected', 'disabled'] },
          overrideReason: { type: 'string', minLength: 1, maxLength: 2000 },
          payload: { type: 'object' },
        },
      },
    },
    (actor, b, _id, r) =>
      studio.memory.save(
        actor,
        (r.params as { projectId: string }).projectId,
        b as unknown as {
          id?: string;
          expectedVersion?: number;
          status: MemoryEntry['status'];
          payload: MemoryPayload;
          overrideReason?: string;
        },
      ),
  );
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
          input: creativeInputSchema,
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
  const artifactBase = base + '/:id/artifacts/:workId';
  route(
    'POST',
    artifactBase + '/review-context',
    {
      params: artifactParams,
      body: {
        type: 'object',
        required: ['revisionId', 'reason'],
        additionalProperties: false,
        properties: { revisionId: uuid, reason: { type: 'string', minLength: 1, maxLength: 1000 } },
      },
    },
    (actor, b, id, r) => {
      const p = r.params as { projectId: string; workId: string };
      return studio.refinements.reviewContext(
        actor,
        p.projectId,
        id,
        p.workId,
        b.revisionId as string,
        b.reason as string,
      );
    },
  );
  route(
    'GET',
    base + '/memory/:memoryId/history',
    {
      params: {
        type: 'object',
        required: ['projectId', 'memoryId'],
        additionalProperties: false,
        properties: { projectId: uuid, memoryId: uuid },
      },
    },
    (actor, _b, _id, r) => {
      const p = r.params as { projectId: string; memoryId: string };
      return studio.memory.history(actor, p.projectId, p.memoryId);
    },
  );
  route(
    'POST',
    artifactBase + '/memory-suggestions',
    {
      params: artifactParams,
      body: { type: 'object', additionalProperties: false, properties: {} },
    },
    (actor, _b, id, r) => {
      const p = r.params as { projectId: string; workId: string };
      return studio.memory.suggest(actor, p.projectId, id, p.workId);
    },
  );
  route(
    'POST',
    artifactBase + '/lifecycle',
    {
      params: artifactParams,
      body: {
        type: 'object',
        required: ['to', 'expectedVersion', 'revisionId', 'hash', 'reason'],
        additionalProperties: false,
        properties: {
          to: { enum: ['working', 'editing', 'approved'] },
          expectedVersion: { type: 'integer', minimum: 1 },
          revisionId: uuid,
          hash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
        },
      },
    },
    (actor, b, id, r) => {
      const p = r.params as { projectId: string; workId: string };
      return studio.refinements.lifecycle(
        actor,
        p.projectId,
        id,
        p.workId,
        b as unknown as {
          to: 'working' | 'editing' | 'approved';
          expectedVersion: number;
          revisionId: string;
          hash: string;
          reason: string;
        },
      );
    },
  );
  route('GET', artifactBase + '/history', { params: artifactParams }, (actor, _b, id, r) => {
    const p = r.params as { projectId: string; workId: string };
    return studio.refinements.history(actor, p.projectId, id, p.workId);
  });
  route(
    'POST',
    artifactBase + '/refine',
    {
      params: artifactParams,
      body: {
        type: 'object',
        required: ['requestKey', 'revisionId', 'feedback', 'input'],
        additionalProperties: false,
        properties: {
          requestKey: uuid,
          revisionId: uuid,
          feedback: { type: 'string', minLength: 1, maxLength: 4000 },
          input: creativeInputSchema,
          selection: {
            type: 'object',
            additionalProperties: false,
            required: ['start', 'end'],
            properties: {
              start: { type: 'integer', minimum: 0 },
              end: { type: 'integer', minimum: 1 },
            },
          },
        },
      },
    },
    async (actor, b, id, r) => {
      const p = r.params as { projectId: string; workId: string };
      const result = await studio.refinements.propose(
        actor,
        p.projectId,
        id,
        p.workId,
        b as unknown as {
          requestKey: string;
          revisionId: string;
          feedback: string;
          input: unknown;
          selection?: Refinement['selection'];
        },
      );
      studio.dispatch(actor, p.projectId, result.id);
      return result;
    },
  );
  route(
    'POST',
    artifactBase + '/decide',
    {
      params: artifactParams,
      body: {
        type: 'object',
        required: ['proposalId', 'decision'],
        additionalProperties: false,
        properties: { proposalId: uuid, decision: { enum: ['accepted', 'rejected'] } },
      },
    },
    (actor, b, id, r) => {
      const p = r.params as { projectId: string; workId: string };
      return studio.refinements.decide(
        actor,
        p.projectId,
        id,
        p.workId,
        b.proposalId as string,
        b.decision as 'accepted' | 'rejected',
      );
    },
  );
  route(
    'POST',
    artifactBase + '/restore',
    {
      params: artifactParams,
      body: {
        type: 'object',
        required: ['expectedRevision', 'revisionId'],
        additionalProperties: false,
        properties: { expectedRevision: uuid, revisionId: uuid },
      },
    },
    (actor, b, id, r) => {
      const p = r.params as { projectId: string; workId: string };
      return studio.refinements.restore(
        actor,
        p.projectId,
        id,
        p.workId,
        b.expectedRevision as string,
        b.revisionId as string,
      );
    },
  );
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
