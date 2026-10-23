import { createPublicKey } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  Portability,
  Layouts,
  packageSigningKey,
  trustedPackageSigner,
  type IdentityService,
  type VisualBibles,
} from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';
export function configurePortability(
  server: FastifyInstance,
  identity: IdentityService,
  bibles: VisualBibles,
) {
  const route = privateRoutes(server, identity),
    uuid = { type: 'string', format: 'uuid' },
    service = async () => new Portability(new Layouts(bibles.rights), await packageSigningKey()),
    params = { type: 'object', required: ['projectId'], properties: { projectId: uuid } },
    body = (properties: Record<string, unknown>, required: string[]) => ({
      type: 'object',
      additionalProperties: false,
      properties,
      required,
    });
  route('GET', '/v1/portability/signing-key', {}, async () => ({
    publicKey: createPublicKey(await packageSigningKey())
      .export({ type: 'spki', format: 'pem' })
      .toString(),
  }));
  route(
    'POST',
    '/v1/projects/:projectId/portability/export',
    {
      params,
      body: body({ recipient: { type: 'string', minLength: 62, maxLength: 100 } }, ['recipient']),
    },
    async (a, b, _id, r) =>
      (await service()).export(
        a,
        (r.params as { projectId: string }).projectId,
        String(b.recipient),
      ),
  );
  const archive = { type: 'string', minLength: 1, maxLength: 24 * 1024 * 1024 },
    signerFingerprint = { type: 'string', pattern: '^[a-f0-9]{64}$' };
  route(
    'POST',
    '/v1/portability/dry-run',
    { body: body({ bytes: archive, signerFingerprint }, ['bytes']) },
    async (a, b) => {
      await identity.requireAdministrator(a);
      const s = await service();
      return s.dryRun(
        Buffer.from(String(b.bytes), 'base64'),
        await trustedPackageSigner(b.signerFingerprint as string | undefined),
      );
    },
    25 * 1024 * 1024,
  );
  route(
    'POST',
    '/v1/portability/import',
    {
      body: body({ bytes: archive, operationId: uuid, signerFingerprint }, [
        'bytes',
        'operationId',
      ]),
    },
    async (a, b) => {
      const s = await service();
      return s.import(
        a,
        Buffer.from(String(b.bytes), 'base64'),
        await trustedPackageSigner(b.signerFingerprint as string | undefined),
        String(b.operationId),
      );
    },
    25 * 1024 * 1024,
  );
}
