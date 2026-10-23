import { configureEducation } from './education.routes.js';
import { configureStoryboards } from './storyboard.routes.js';
import { configureMedia } from './media.routes.js';
import { configureNarratives } from './narrative.routes.js';
import { configureLocalization } from './localization.routes.js';
import { configureLayouts } from './layout.routes.js';
import { configureProductionProfiles } from './production-profiles.routes.js';
import { configureProducts } from './products.routes.js';
import { configureColoring } from './coloring.routes.js';
import type { FastifyInstance } from 'fastify';
import {
  VisualBibles,
  ImageEdits,
  VisualGeneration,
  AiService,
  Works,
  Comics,
  ComicGeneration,
  ComicExports,
  type IdentityService,
} from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configureVisual(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  configureColoring(server, identity, bibles);
  configureProducts(server, identity, bibles);
  configureEducation(server, identity, bibles);
  configureStoryboards(server, identity, bibles);
  configureMedia(server, identity, bibles);
  configureNarratives(server, identity, bibles);
  configureLocalization(server, identity, bibles);
  configureLayouts(server, identity, bibles);
  configureProductionProfiles(server, identity, bibles);
  const edits = new ImageEdits(bibles.rights);
  const generation = new VisualGeneration(
    new AiService(new Works(bibles.projects.pool, bibles.projects.identity)),
    bibles,
  );
  const comics = new Comics(bibles);
  const comicGeneration = new ComicGeneration(comics, generation);
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    text = { type: 'string', minLength: 1, maxLength: 2000 },
    list = { type: 'array', maxItems: 100, items: text };
  const params = {
      type: 'object',
      required: ['projectId'],
      additionalProperties: false,
      properties: { projectId: uuid },
    },
    idParams = {
      type: 'object',
      required: ['projectId', 'id'],
      additionalProperties: false,
      properties: { projectId: uuid, id: uuid },
    },
    base = '/v1/projects/:projectId/visual';
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  const comicExports = new ComicExports(comics);
  route(
    'POST',
    base + '/comics/:id/exports',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['format', 'languageLayerId'],
        additionalProperties: false,
        properties: {
          format: { enum: ['pdf', 'png', 'web', 'editable'] },
          languageLayerId: { anyOf: [uuid, { type: 'null' }] },
        },
      },
    },
    (a, b, id, r) =>
      comicExports.create(
        a,
        project(r),
        id,
        b.format as string,
        b.languageLayerId as string | null,
      ),
  );
  route(
    'GET',
    '/v1/studios/exports/:id',
    { params: { type: 'object', required: ['id'], properties: { id: uuid } } },
    (a, _b, id) => comicExports.get(a, id),
  );
  route(
    'POST',
    base + '/comics/plan',
    {
      params,
      body: {
        type: 'object',
        required: ['sources', 'format'],
        additionalProperties: false,
        properties: {
          sources: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object' } },
          format: { enum: ['comic', 'manhwa'] },
        },
      },
    },
    (a, b, _id, r) =>
      comicGeneration.plan(
        a,
        project(r),
        b.sources as Parameters<ComicGeneration['plan']>[2],
        b.format as 'comic' | 'manhwa',
      ),
  );
  route(
    'POST',
    base + '/comics/:id/attach-proposal',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['panelId', 'jobId', 'expectedVersion'],
        additionalProperties: false,
        properties: {
          panelId: uuid,
          jobId: uuid,
          layerId: uuid,
          expectedVersion: { type: 'integer', minimum: 1 },
        },
      },
    },
    (a, b, id, r) =>
      comicGeneration.attachImage(
        a,
        project(r),
        id,
        b as unknown as Parameters<ComicGeneration['attachImage']>[3],
      ),
  );
  route('GET', base + '/comics', { params }, (a, _b, _id, r) => comics.list(a, project(r)));
  route(
    'POST',
    base + '/comics',
    {
      params,
      body: {
        type: 'object',
        required: ['document', 'expectedVersion'],
        additionalProperties: false,
        properties: {
          document: { type: 'object' },
          expectedVersion: { type: 'integer', minimum: 0 },
          comicId: uuid,
        },
      },
    },
    (a, b, _id, r) => comics.save(a, project(r), b as unknown as Parameters<Comics['save']>[2]),
  );
  route('GET', base + '/comics/:id', { params: idParams }, (a, _b, id, r) =>
    comics.get(a, project(r), id),
  );
  route(
    'POST',
    base + '/comics/:id/commands',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['expectedVersion', 'command'],
        additionalProperties: false,
        properties: {
          expectedVersion: { type: 'integer', minimum: 1 },
          command: {
            type: 'object',
            required: ['type'],
            properties: { type: { enum: ['resize', 'reorder', 'split', 'merge', 'grid'] } },
          },
        },
      },
    },
    (a, b, id, r) =>
      comics.command(a, project(r), id, b as unknown as Parameters<Comics['command']>[3]),
  );
  route(
    'POST',
    base + '/comics/:id/approve-image',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['layerId'],
        additionalProperties: false,
        properties: { layerId: uuid },
      },
    },
    (a, b, id, r) => comics.approveImage(a, project(r), id, b.layerId as string),
  );
  route(
    'POST',
    base + '/proposals',
    {
      params,
      body: {
        type: 'object',
        required: ['key', 'sourceVersionId', 'bibleVersionId', 'maskEditId', 'quoteId', 'seed'],
        additionalProperties: false,
        properties: {
          key: uuid,
          sourceVersionId: uuid,
          bibleVersionId: uuid,
          maskEditId: { anyOf: [uuid, { type: 'null' }] },
          quoteId: uuid,
          seed: { type: 'integer', minimum: 0, maximum: 2147483647 },
        },
      },
    },
    (a, b, _id, r) =>
      generation.create(a, project(r), b as unknown as Parameters<VisualGeneration['create']>[2]),
  );
  route('GET', base + '/proposals/:id', { params: idParams }, async (a, _b, id, r) => {
    const p = await generation.get(a, id);
    if (p.project_id !== project(r)) throw new Error('VISUAL_PROPOSAL_SCOPE_INVALID');
    return p;
  });
  route(
    'POST',
    base + '/proposals/:id/decision',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['decision', 'identity', 'space', 'style', 'notes'],
        additionalProperties: false,
        properties: {
          decision: { enum: ['accepted', 'rejected'] },
          identity: { enum: ['confirmed', 'uncertain', 'rejected'] },
          space: { enum: ['confirmed', 'uncertain', 'rejected'] },
          style: { enum: ['confirmed', 'uncertain', 'rejected'] },
          notes: { type: 'string', minLength: 1, maxLength: 2000 },
        },
      },
    },
    async (a, b, id, r) => {
      const p = await generation.get(a, id);
      if (p.project_id !== project(r)) throw new Error('VISUAL_PROPOSAL_SCOPE_INVALID');
      return generation.decide(a, id, b as unknown as Parameters<VisualGeneration['decide']>[2]);
    },
  );
  const operation = {
    type: 'object',
    required: ['type'],
    additionalProperties: false,
    properties: {
      type: { enum: ['crop', 'scale', 'mask', 'brush', 'color', 'layer'] },
      x: { type: 'integer', minimum: 0, maximum: 8192 },
      y: { type: 'integer', minimum: 0, maximum: 8192 },
      width: { type: 'integer', minimum: 1, maximum: 8192 },
      height: { type: 'integer', minimum: 1, maximum: 8192 },
      radius: { type: 'integer', minimum: 1, maximum: 1024 },
      value: { type: 'integer', minimum: 0, maximum: 255 },
      color: { type: 'string', pattern: '^#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?$' },
      brightness: { type: 'number', minimum: -1, maximum: 1 },
      saturation: { type: 'number', minimum: 0, maximum: 2 },
      assetVersionId: uuid,
      opacity: { type: 'number', minimum: 0, maximum: 1 },
    },
  };
  const spec = {
    type: 'object',
    required: ['schemaVersion', 'ppi', 'operations'],
    additionalProperties: false,
    properties: {
      schemaVersion: { const: 1 },
      ppi: { type: 'number', minimum: 36, maximum: 2400 },
      operations: { type: 'array', maxItems: 200, items: operation },
    },
  };
  route(
    'POST',
    base + '/edits',
    {
      params,
      body: {
        type: 'object',
        required: ['key', 'sourceVersionId', 'spec'],
        additionalProperties: false,
        properties: { key: uuid, sourceVersionId: uuid, spec },
      },
    },
    (a, b, _id, r) => edits.save(a, project(r), b as unknown as Parameters<ImageEdits['save']>[2]),
  );
  route('GET', base + '/edits/:id', { params: idParams }, (a, _b, id, r) =>
    edits.get(a, project(r), id),
  );
  const document = {
    type: 'object',
    additionalProperties: false,
    required: [
      'schemaVersion',
      'title',
      'style',
      'palette',
      'forbidden',
      'characters',
      'boards',
      'canonSnapshotId',
    ],
    properties: {
      schemaVersion: { const: 1 },
      title: text,
      style: text,
      palette: {
        type: 'array',
        minItems: 1,
        maxItems: 30,
        items: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
      },
      forbidden: list,
      canonSnapshotId: { anyOf: [uuid, { type: 'null' }] },
      characters: {
        type: 'array',
        maxItems: 100,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name', 'traits', 'forbidden'],
          properties: { id: uuid, name: text, traits: list, forbidden: list },
        },
      },
      boards: {
        type: 'array',
        maxItems: 30,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'title', 'refs'],
          properties: {
            id: uuid,
            title: text,
            refs: {
              type: 'array',
              maxItems: 100,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['assetVersionId', 'licenseVersionId', 'role', 'alt'],
                properties: {
                  assetVersionId: uuid,
                  licenseVersionId: { anyOf: [uuid, { type: 'null' }] },
                  role: { enum: ['character', 'space', 'style'] },
                  alt: text,
                },
              },
            },
          },
        },
      },
    },
  };
  route('GET', base + '/bibles', { params }, (a, _b, _id, r) => bibles.list(a, project(r)));
  route(
    'POST',
    base + '/bibles',
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['document', 'expectedVersion'],
        properties: { document, expectedVersion: { type: 'integer', minimum: 0 }, bibleId: uuid },
      },
    },
    (a, b, _id, r) =>
      bibles.save(a, project(r), b as unknown as Parameters<VisualBibles['save']>[2]),
  );
  route('GET', base + '/bibles/:id', { params: idParams }, (a, _b, id, r) =>
    bibles.get(a, project(r), id),
  );
  route(
    'POST',
    base + '/bibles/:id/approve',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['hash'],
        additionalProperties: false,
        properties: { hash: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
      },
    },
    (a, b, id, r) => bibles.approve(a, project(r), id, b.hash as string),
  );
}
