import type { FastifyInstance } from 'fastify';
import {
  Books,
  BookExports,
  BookGeneration,
  AiService,
  type Assets,
  type IdentityService,
} from '@vega/application';
import { chapterHash, type BookStyle, type SnapshotNode } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureBooks(
  server: FastifyInstance,
  identity: IdentityService,
  books: Books,
  assets?: Assets,
) {
  const exports = new BookExports(books, undefined, assets);
  const generation = new BookGeneration(new AiService(books.works));
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = {
      type: 'object',
      additionalProperties: false,
      required: ['projectId', 'workId', 'branchId'],
      properties: { projectId: uuid, workId: uuid, branchId: uuid },
    };
  const scope = (a: { organizationId: string }, r: { params: unknown }) => ({
    ...(r.params as { projectId: string; workId: string; branchId: string }),
    organizationId: a.organizationId,
  });
  const base = '/v1/projects/:projectId/works/:workId/branches/:branchId/book';
  route(
    'POST',
    base + '/exports',
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['revisionId', 'format'],
        properties: { revisionId: uuid, format: { enum: ['epub', 'docx', 'pdf'] } },
      },
    },
    (a, b, _id, r) => exports.create(a, scope(a, r), b.revisionId as string, b.format as string),
  );
  route(
    'GET',
    '/v1/books/exports/:id',
    { params: { type: 'object', required: ['id'], properties: { id: uuid } } },
    (a, _b, id) => exports.get(a, id),
  );
  const planParams = {
    type: 'object',
    required: ['projectId', 'id'],
    properties: { projectId: uuid, id: uuid },
  };
  route('GET', '/v1/projects/:projectId/books/plans/:id', { params: planParams }, (a, _b, id, r) =>
    generation.plan(a, (r.params as { projectId: string }).projectId, id),
  );
  route(
    'POST',
    base + '/regenerate',
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['revisionId', 'chapterId', 'quoteId'],
        properties: { revisionId: uuid, chapterId: uuid, quoteId: uuid },
      },
    },
    (a, b, _id, r) =>
      generation.regenerate(
        a,
        scope(a, r),
        b as unknown as Parameters<BookGeneration['regenerate']>[2],
      ),
  );
  route(
    'POST',
    base + '/check',
    {
      params,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['revisionId'],
        properties: {
          revisionId: uuid,
          terminology: {
            type: 'array',
            maxItems: 100,
            items: {
              type: 'object',
              required: ['preferred', 'forbidden'],
              additionalProperties: false,
              properties: {
                preferred: { type: 'string', minLength: 1, maxLength: 100 },
                forbidden: { type: 'string', minLength: 1, maxLength: 100 },
              },
            },
          },
        },
      },
    },
    (a, b, _id, r) =>
      generation.check(
        a,
        scope(a, r),
        b.revisionId as string,
        b.terminology as Parameters<BookGeneration['check']>[3],
      ),
  );
  route(
    'POST',
    '/v1/projects/:projectId/books/generate',
    {
      params: { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
      body: {
        type: 'object',
        required: ['profileId', 'planHash', 'quoteId', 'style'],
        additionalProperties: false,
        properties: {
          profileId: uuid,
          planHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
          quoteId: uuid,
          style: { type: 'object' },
        },
      },
    },
    (a, b, _id, r) =>
      generation.start(
        a,
        (r.params as { projectId: string }).projectId,
        b as unknown as Parameters<BookGeneration['start']>[2],
      ),
  );
  route(
    'POST',
    '/v1/projects/:projectId/books',
    {
      params: { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
      body: {
        type: 'object',
        required: ['title', 'style'],
        additionalProperties: false,
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 200 },
          style: {
            type: 'object',
            required: ['language', 'style', 'pov', 'tense', 'font', 'fontSize'],
            additionalProperties: false,
            properties: {
              language: { type: 'string', minLength: 1, maxLength: 100 },
              style: { type: 'string', minLength: 1, maxLength: 1000 },
              pov: { enum: ['first', 'third_limited', 'omniscient'] },
              tense: { enum: ['past', 'present'] },
              font: { enum: ['DroidSansMono', 'NotoNaskhArabic'] },
              fontSize: { type: 'number', minimum: 8, maximum: 32 },
            },
          },
        },
      },
    },
    (a, b, _id, r) =>
      books.create(
        a,
        (r.params as { projectId: string }).projectId,
        b.title as string,
        b.style as unknown as BookStyle,
      ),
  );
  route('GET', base, { params }, async (a, _b, _id, r) => {
    const book = await books.get(a, scope(a, r));
    return {
      ...book,
      chapters: book.nodes
        .filter((n) => n.data.type === 'chapter')
        .map((n) => ({ id: n.id, hash: chapterHash(book.nodes, n.id) })),
    };
  });
  route(
    'POST',
    base,
    {
      params,
      body: {
        type: 'object',
        required: ['expectedHead', 'nodes'],
        additionalProperties: false,
        properties: {
          expectedHead: uuid,
          nodes: { type: 'array', minItems: 1, maxItems: 10000, items: { type: 'object' } },
        },
      },
    },
    (a, b, _id, r) =>
      books.save(a, scope(a, r), b.expectedHead as string, b.nodes as SnapshotNode[]),
  );
  route(
    'POST',
    base + '/approve-chapter',
    {
      params,
      body: {
        type: 'object',
        required: ['revisionId', 'chapterId', 'hash', 'reason'],
        additionalProperties: false,
        properties: {
          revisionId: uuid,
          chapterId: uuid,
          hash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
        },
      },
    },
    (a, b, _id, r) =>
      books.approveChapter(a, scope(a, r), b as unknown as Parameters<Books['approveChapter']>[2]),
  );
}
