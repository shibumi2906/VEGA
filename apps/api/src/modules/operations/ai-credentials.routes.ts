import type { FastifyInstance } from 'fastify';
import type { AiCredentials, IdentityService } from '@vega/application';
import { privateRoutes } from '../../http/private-routes.js';

export function configureAiCredentials(
  server: FastifyInstance,
  identity: IdentityService,
  credentials: AiCredentials,
) {
  const route = privateRoutes(server, identity);
  const path = '/v1/admin/ai/openai-key';
  const version = { type: 'integer', minimum: 0 };
  route('GET', path, {}, (actor) => credentials.status(actor));
  route(
    'POST',
    path,
    {
      body: {
        type: 'object',
        required: ['apiKey', 'expectedVersion'],
        additionalProperties: false,
        properties: {
          apiKey: { type: 'string', minLength: 1, maxLength: 1024 },
          expectedVersion: version,
        },
      },
    },
    (actor, body) => credentials.save(actor, body.apiKey, body.expectedVersion as number),
    2048,
  );
  route(
    'POST',
    path + '/remove',
    {
      body: {
        type: 'object',
        required: ['expectedVersion'],
        additionalProperties: false,
        properties: { expectedVersion: version },
      },
    },
    (actor, body) => credentials.remove(actor, body.expectedVersion as number),
    256,
  );
}
