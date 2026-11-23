import type { FastifyInstance } from 'fastify';
import type { CreativeStudio, IdentityService } from '@vega/application';
import {
  nativeKinds,
  type NativeRef,
  type NativeOperation,
  type NativePreferences,
} from '@vega/domain';
import { privateRoutes } from '../../http/private-routes.js';

export function configureNative(
  server: FastifyInstance,
  identity: IdentityService,
  studio: CreativeStudio,
) {
  const route = privateRoutes(server, identity);
  const uuid = { type: 'string', format: 'uuid' };
  const params = {
    type: 'object',
    additionalProperties: false,
    required: ['projectId'],
    properties: { projectId: uuid },
  };
  const ref = {
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'id'],
    properties: { kind: { enum: nativeKinds }, id: uuid, workId: uuid, branchId: uuid },
  };
  const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
    type: 'object',
    additionalProperties: false,
    required,
    properties,
  });
  const base = '/v1/projects/:projectId/creative/native';
  const project = (r: { params: unknown }) => (r.params as { projectId: string }).projectId;
  route('POST', base + '/source', { params, body: object({ ref }) }, (a, b, _i, r) =>
    studio.native.source(a, project(r), b.ref as NativeRef),
  );
  route('POST', base + '/history', { params, body: object({ ref }) }, (a, b, _i, r) =>
    studio.native.history(a, project(r), b.ref as NativeRef),
  );
  route(
    'POST',
    base + '/propose',
    {
      params,
      body: object({
        requestKey: uuid,
        operation: object({
          ref,
          expectedHash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
          paths: {
            type: 'array',
            minItems: 1,
            maxItems: 60,
            uniqueItems: true,
            items: { type: 'string', maxLength: 200 },
          },
          feedback: { type: 'string', minLength: 1, maxLength: 4000 },
        }),
        preferences: object({
          locale: { type: 'string', maxLength: 20 },
          style: { type: 'string', minLength: 1, maxLength: 2000 },
          useExperience: { type: 'boolean' },
        }),
      }),
    },
    async (a, b, _i, r) => {
      const result = await studio.native.propose(
        a,
        project(r),
        b as unknown as {
          requestKey: string;
          operation: NativeOperation;
          preferences: NativePreferences;
        },
      );
      studio.dispatch(a, project(r), result.id);
      return result;
    },
  );
  route(
    'POST',
    base + '/decide',
    {
      params,
      body: object(
        { proposalId: uuid, decision: { enum: ['accepted', 'rejected'] }, lockToken: uuid },
        ['proposalId', 'decision'],
      ),
    },
    (a, b, _i, r) =>
      studio.native.decide(
        a,
        project(r),
        b.proposalId as string,
        b.decision as 'accepted' | 'rejected',
        b.lockToken as string | undefined,
      ),
  );
  route(
    'POST',
    base + '/restore',
    {
      params,
      body: object(
        {
          ref,
          expectedHash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
          expectedHead: uuid,
          lockToken: uuid,
        },
        ['ref', 'expectedHash', 'expectedHead'],
      ),
    },
    (a, b, _i, r) =>
      studio.native.restore(
        a,
        project(r),
        b.ref as NativeRef,
        b.expectedHash as string,
        b.expectedHead as string,
        b.lockToken as string | undefined,
      ),
  );
  route(
    'POST',
    base + '/draft',
    { params, body: object({ ref, expectedHash: { type: 'string', pattern: '^[0-9a-f]{64}$' } }) },
    (a, b, _i, r) =>
      studio.native.draft(a, project(r), b.ref as NativeRef, b.expectedHash as string),
  );
}
