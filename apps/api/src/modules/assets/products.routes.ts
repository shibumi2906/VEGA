import type { FastifyInstance } from 'fastify';
import {
  Products,
  ProductExports,
  RightsFindings,
  type VisualBibles,
  type IdentityService,
} from '@vega/application';
import { productTemplate, type ProductDocument, type ProductKind } from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';
export function configureProducts(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const service = new Products(bibles.rights),
    route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
    idParams = {
      type: 'object',
      required: ['projectId', 'id'],
      properties: { projectId: uuid, id: uuid },
    },
    base = '/v1/projects/:projectId/products';
  const exports = new ProductExports(service, bibles),
    findings = new RightsFindings(bibles.rights);
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  route(
    'POST',
    base + '/:id/exports',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['format'],
        additionalProperties: false,
        properties: { format: { enum: ['svg', 'png', 'pdf'] } },
      },
    },
    (a, b, id, r) => exports.create(a, project(r), id, b.format as string),
  );
  route(
    'POST',
    base + '/findings',
    {
      params,
      body: {
        type: 'object',
        required: ['sourceVersionId', 'candidateVersionId'],
        additionalProperties: false,
        properties: { sourceVersionId: uuid, candidateVersionId: uuid },
      },
    },
    (a, b, _id, r) =>
      findings.compare(a, project(r), b.sourceVersionId as string, b.candidateVersionId as string),
  );
  route('GET', base + '/findings/:id', { params: idParams }, (a, _b, id, r) =>
    findings.get(a, project(r), id),
  );
  route(
    'POST',
    base + '/findings/:id/reviews',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['decision', 'notes'],
        additionalProperties: false,
        properties: {
          decision: { enum: ['similar', 'different', 'uncertain'] },
          notes: { type: 'string', minLength: 1, maxLength: 4000 },
        },
      },
    },
    (a, b, id, r) => findings.review(a, project(r), id, b.decision as string, b.notes as string),
  );
  route('GET', base, { params }, (a, _b, _id, r) => service.list(a, project(r)));
  route(
    'POST',
    base + '/create',
    {
      params,
      body: {
        type: 'object',
        required: ['template'],
        additionalProperties: false,
        properties: {
          template: { enum: ['cover', 'poster', 'clothing', 'mug', 'sticker', 'puzzle'] },
        },
      },
    },
    (a, b, _id, r) =>
      service.save(a, project(r), {
        document: productTemplate(b.template as ProductKind),
        expectedVersion: 0,
      }),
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
        document: b.document as unknown as ProductDocument,
        ...(b.documentId ? { documentId: b.documentId as string } : {}),
        expectedVersion: b.expectedVersion as number,
      }),
  );
  route('GET', base + '/:id', { params: idParams }, (a, _b, id, r) =>
    service.get(a, project(r), id),
  );
  route('GET', base + '/:id/mockup', { params: idParams }, (a, _b, id, r) =>
    service.preview(a, project(r), id),
  );
}
