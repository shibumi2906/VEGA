import { configureDownloads } from './download.controller.js';
import type { FastifyInstance } from 'fastify';
import {
  IdentityError,
  Rights,
  AssetScanner,
  DockerScanner,
  type Assets,
  type IdentityService,
} from '@vega/application';
import { privateRoutes, idParams } from '../../http/private-routes.js';
export function configureAssets(
  server: FastifyInstance,
  identity: IdentityService,
  assets: Assets,
) {
  const rights = new Rights(assets);
  routeResources();
  function routeResources() {
    const route = privateRoutes(server, identity),
      uuid = { type: 'string', format: 'uuid' };
    route(
      'GET',
      '/v1/resources',
      {
        querystring: {
          type: 'object',
          required: ['projectId'],
          additionalProperties: false,
          properties: { projectId: uuid, search: { type: 'string', maxLength: 100 } },
        },
      },
      async (actor, _body, _id, request) => {
        const q = request.query as { projectId: string; search?: string };
        return rights.list(actor, q.projectId, q.search);
      },
    );
    route(
      'POST',
      '/v1/resources',
      {
        body: {
          type: 'object',
          required: ['uploadId', 'name', 'provenance'],
          additionalProperties: false,
          properties: {
            uploadId: uuid,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            provenance: { type: 'object' },
            assetId: uuid,
          },
        },
      },
      async (actor, b) =>
        rights.addAsset(
          actor,
          String(b.uploadId),
          String(b.name),
          b.provenance as Record<string, unknown>,
          b.assetId as string | undefined,
        ),
    );
    route(
      'POST',
      '/v1/resources/versions/:id/licenses',
      {
        params: idParams,
        body: {
          type: 'object',
          required: ['terms'],
          additionalProperties: false,
          properties: { terms: { type: 'object' }, evidenceId: uuid },
        },
      },
      async (actor, b, id) =>
        rights.license(
          actor,
          id,
          b.terms as Parameters<Rights['license']>[2],
          b.evidenceId as string | undefined,
        ),
    );
  }
  configureDownloads(server, identity, assets);
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' };
  server.addContentTypeParser('application/octet-stream', (_request, payload, done) =>
    done(null, payload),
  );
  route(
    'POST',
    '/v1/assets/uploads',
    {
      body: {
        type: 'object',
        required: ['projectId', 'filename', 'mime', 'hash', 'size'],
        additionalProperties: false,
        properties: {
          projectId: uuid,
          filename: { type: 'string', minLength: 1, maxLength: 200 },
          mime: { enum: ['text/plain', 'image/png', 'application/zip', 'video/mp4', 'audio/wav'] },
          hash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
          size: { type: 'integer', minimum: 1, maximum: 16777216 },
        },
      },
    },
    async (actor, body) =>
      assets.create(
        actor,
        String(body.projectId),
        body as unknown as Parameters<Assets['create']>[2],
      ),
  );
  route(
    'POST',
    '/v1/assets/uploads/:id/content',
    { params: idParams },
    async (actor, _body, id, request) => {
      if (request.headers['content-type'] !== 'application/octet-stream')
        throw new IdentityError(415, 'UPLOAD_CONTENT_TYPE_REQUIRED');
      return assets.upload(actor, id, request.body as AsyncIterable<Uint8Array>);
    },
  );
  route(
    'POST',
    '/v1/assets/uploads/:id/finalize',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['hash'],
        additionalProperties: false,
        properties: { hash: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
      },
    },
    async (actor, body, id) => assets.finalize(actor, id, String(body.hash)),
  );
  route('POST', '/v1/assets/uploads/:id/scan', { params: idParams }, async (actor, _body, id) =>
    new AssetScanner(assets, new DockerScanner()).scan(actor, id),
  );
  route('GET', '/v1/assets/:id', { params: idParams }, async (actor, _body, id) =>
    assets.get(actor, id),
  );
}
