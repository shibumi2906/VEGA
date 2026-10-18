import type { FastifyInstance } from 'fastify';
import { Continuity, CanonSnapshots, type Canon, type IdentityService } from '@vega/application';
import { privateRoutes, idParams } from '../../http/private-routes.js';
export function configureCanon(server: FastifyInstance, identity: IdentityService, canon: Canon) {
  const continuity = new Continuity(canon),
    snapshots = new CanonSnapshots(continuity);
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    base = '/v1/projects/:id/canon';
  route(
    'GET',
    base,
    {
      params: idParams,
      querystring: { type: 'object', additionalProperties: false, properties: { branchId: uuid } },
    },
    async (a, _b, id, r) => canon.view(a, id, (r.query as { branchId?: string }).branchId),
  );
  route(
    'POST',
    base + '/branches',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['name'],
        additionalProperties: false,
        properties: { name: { type: 'string', minLength: 1, maxLength: 100 } },
      },
    },
    async (a, b, id) => canon.branch(a, id, String(b.name)),
  );
  route(
    'POST',
    base + '/entities',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['branchId', 'kind', 'label'],
        additionalProperties: false,
        properties: {
          branchId: uuid,
          kind: { enum: ['character', 'location', 'object', 'organization', 'rule'] },
          label: { type: 'string', minLength: 1, maxLength: 200 },
          data: { type: 'object' },
          entityId: uuid,
          expectedVersion: { type: 'integer', minimum: 0 },
        },
      },
    },
    async (a, b, id) => canon.entity(a, id, b as unknown as Parameters<Canon['entity']>[2]),
  );
  route(
    'POST',
    base + '/facts',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['branchId', 'subjectVersionId', 'predicate', 'value', 'time', 'sources'],
        additionalProperties: false,
        properties: {
          branchId: uuid,
          subjectVersionId: uuid,
          predicate: { type: 'string' },
          value: { type: 'object' },
          time: { type: 'object' },
          sources: { type: 'array', maxItems: 50, items: { type: 'object' } },
          factId: uuid,
          expectedVersion: { type: 'integer', minimum: 0 },
        },
      },
    },
    async (a, b, id) => canon.fact(a, id, b as unknown as Parameters<Canon['fact']>[2]),
  );
  route(
    'POST',
    base + '/events',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['branchId', 'label', 'kind', 'time'],
        additionalProperties: false,
        properties: {
          branchId: uuid,
          label: { type: 'string', maxLength: 200 },
          kind: { enum: ['event', 'birth', 'appearance'] },
          time: { type: 'object' },
          entityVersionId: uuid,
          expectedAge: { type: 'number', minimum: 0 },
          eventId: uuid,
          expectedVersion: { type: 'integer', minimum: 1 },
          scene: {
            type: 'object',
            required: ['workId', 'revisionId', 'nodeId'],
            additionalProperties: false,
            properties: { workId: uuid, revisionId: uuid, nodeId: uuid },
          },
        },
      },
    },
    async (a, b, id) => continuity.event(a, id, b as unknown as Parameters<Continuity['event']>[2]),
  );
  route(
    'POST',
    base + '/knowledge',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['branchId', 'characterVersionId', 'factVersionId', 'eventId', 'kind'],
        additionalProperties: false,
        properties: {
          branchId: uuid,
          characterVersionId: uuid,
          factVersionId: uuid,
          eventId: uuid,
          kind: { enum: ['learned', 'used'] },
        },
      },
    },
    async (a, b, id) =>
      continuity.knowledge(a, id, b as unknown as Parameters<Continuity['knowledge']>[2]),
  );
  route(
    'POST',
    base + '/check',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['branchId'],
        additionalProperties: false,
        properties: { branchId: uuid },
      },
    },
    async (a, b, id) => {
      const {
        id: checkId,
        hash,
        issues,
        truncated,
      } = await continuity.check(a, id, String(b.branchId));
      return { id: checkId, hash, issues, truncated };
    },
  );
  route(
    'GET',
    base + '/compare',
    {
      params: idParams,
      querystring: {
        type: 'object',
        required: ['left', 'right'],
        additionalProperties: false,
        properties: { left: uuid, right: uuid },
      },
    },
    async (a, _b, id, r) => {
      const q = r.query as { left: string; right: string };
      return continuity.compare(a, id, q.left, q.right);
    },
  );
  route(
    'POST',
    base + '/snapshots',
    {
      params: idParams,
      body: {
        type: 'object',
        required: ['branchId'],
        additionalProperties: false,
        properties: { branchId: uuid },
      },
    },
    async (a, b, id) => snapshots.create(a, id, String(b.branchId)),
  );
  route(
    'GET',
    base + '/snapshots',
    {
      params: idParams,
      querystring: {
        type: 'object',
        required: ['branchId'],
        additionalProperties: false,
        properties: { branchId: uuid },
      },
    },
    async (a, _b, id, r) => snapshots.list(a, id, (r.query as { branchId: string }).branchId),
  );
  route(
    'POST',
    base + '/snapshots/:snapshotId/approve',
    {
      params: {
        ...idParams,
        required: ['id', 'snapshotId'],
        properties: { ...idParams.properties, snapshotId: uuid },
      },
      body: {
        type: 'object',
        required: ['hash', 'reason'],
        additionalProperties: false,
        properties: {
          hash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
        },
      },
    },
    async (a, b, id, r) =>
      snapshots.approve(
        a,
        id,
        (r.params as { snapshotId: string }).snapshotId,
        String(b.hash),
        String(b.reason),
      ),
  );
  route(
    'GET',
    base + '/versions/:versionId',
    {
      params: {
        ...idParams,
        required: ['id', 'versionId'],
        properties: { ...idParams.properties, versionId: uuid },
      },
    },
    async (a, _b, id, r) => canon.version(a, id, (r.params as { versionId: string }).versionId),
  );
  route(
    'GET',
    base + '/page',
    {
      params: idParams,
      querystring: {
        type: 'object',
        required: ['branchId', 'kind'],
        additionalProperties: false,
        properties: { branchId: uuid, kind: { enum: ['relations', 'events'] }, cursor: uuid },
      },
    },
    async (a, _b, id, r) => {
      const q = r.query as { branchId: string; kind: 'relations' | 'events'; cursor?: string };
      return canon.page(a, id, q.branchId, q.kind, q.cursor);
    },
  );
}
