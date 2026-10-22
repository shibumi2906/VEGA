import type { FastifyInstance } from 'fastify';
import {
  MediaSources,
  MediaTimelines,
  MediaExports,
  MediaProfiles,
  type VisualBibles,
  type IdentityService,
} from '@vega/application';
import type { MediaTimeline, MediaStyleProfile } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureMedia(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const service = new MediaSources(bibles.rights),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
    idParams = {
      type: 'object',
      required: ['projectId', 'id'],
      properties: { projectId: uuid, id: uuid },
    },
    base = '/v1/projects/:projectId/media';
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  const timelines = new MediaTimelines(service);
  const profiles = new MediaProfiles(timelines);
  route(
    'POST',
    base + '/profiles',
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
      profiles.save(a, project(r), {
        document: b.document as unknown as MediaStyleProfile,
        expectedVersion: b.expectedVersion as number,
        ...(b.documentId ? { documentId: b.documentId as string } : {}),
      }),
  );
  route('GET', base + '/profiles/:id', { params: idParams }, (a, _b, id, r) =>
    profiles.get(a, project(r), id),
  );
  route(
    'POST',
    base + '/profiles/:id/plan',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['timelineRevisionId'],
        additionalProperties: false,
        properties: { timelineRevisionId: uuid },
      },
    },
    (a, b, id, r) => profiles.plan(a, project(r), id, b.timelineRevisionId as string),
  );
  const exports = new MediaExports(timelines);
  route(
    'POST',
    base + '/timelines/:id/exports',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['format'],
        additionalProperties: false,
        properties: { format: { enum: ['mp4', 'vtt', 'srt', 'json'] } },
      },
    },
    (a, b, id, r) => exports.create(a, project(r), id, b.format as string),
  );
  route('GET', base + '/timelines/exports/:id', { params: idParams }, async (a, _b, id, r) => {
    const job = await exports.artifacts.jobs.get(a, id);
    if (job.project_id !== project(r)) throw new Error('MEDIA_EXPORT_SCOPE');
    return exports.artifacts.get(a, id);
  });
  route('GET', base + '/timelines', { params }, (a, _b, _id, r) => timelines.list(a, project(r)));
  route('GET', base + '/timelines/:id', { params: idParams }, (a, _b, id, r) =>
    timelines.get(a, project(r), id),
  );
  route(
    'POST',
    base + '/timelines',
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
          lockToken: uuid,
        },
      },
    },
    (a, b, _id, r) =>
      timelines.save(a, project(r), {
        document: b.document as unknown as MediaTimeline,
        expectedVersion: b.expectedVersion as number,
        ...(b.documentId ? { documentId: b.documentId as string } : {}),
        ...(b.lockToken ? { lockToken: b.lockToken as string } : {}),
      }),
  );
  route(
    'POST',
    base + '/timelines/:id/lock',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['action'],
        additionalProperties: false,
        properties: { action: { enum: ['acquire', 'renew', 'release', 'override'] }, token: uuid },
      },
    },
    (a, b, id, r) =>
      timelines.lock(a, project(r), id, {
        action: b.action as 'acquire' | 'renew' | 'release' | 'override',
        ...(b.token ? { token: b.token as string } : {}),
      }),
  );
  route(
    'POST',
    base + '/sources',
    {
      params,
      body: {
        type: 'object',
        required: ['assetVersionId'],
        additionalProperties: false,
        properties: { assetVersionId: uuid },
      },
    },
    (a, b, _id, r) => service.import(a, project(r), b.assetVersionId as string),
  );
  route('GET', base + '/sources/:id', { params: idParams }, async (a, _b, id, r) => {
    const source = await service.get(a, project(r), id);
    return {
      id: source.id,
      originalVersionId: source.original_version_id,
      originalHash: source.original_hash,
      proxyHash: source.proxy_hash,
      metadata: source.metadata,
      toolchain: source.toolchain,
    };
  });
  route('GET', base + '/sources/:id/proxy', { params: idParams }, async (a, _b, id, r) => {
    const source = await service.get(a, project(r), id);
    return { mime: source.proxy_mime, bytes: source.proxy.toString('base64'), proxy: true };
  });
}
