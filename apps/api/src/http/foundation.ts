import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export function requireMatch(request: FastifyRequest, version: number): void {
  const expected = request.headers['if-match'];
  if (!expected) throw new ApiError(428, 'PRECONDITION_REQUIRED', 'If-Match is required');
  if (expected !== `"v${version}"`)
    throw new ApiError(412, 'PRECONDITION_FAILED', 'Resource changed');
}
export function sendError(reply: FastifyReply, error: unknown): void {
  const status = error instanceof ApiError ? error.status : 500;
  void reply.code(status).send({
    error: {
      code: error instanceof ApiError ? error.code : 'INTERNAL_ERROR',
      message: error instanceof ApiError ? error.message : 'Request could not be completed',
      correlation_id: reply.getHeader('x-correlation-id'),
    },
  });
}
export function httpErrorHandler(
  error: unknown,
  _request: FastifyRequest,
  reply: FastifyReply,
): void {
  if (typeof error === 'object' && error !== null && 'validation' in error)
    sendError(reply, new ApiError(422, 'VALIDATION_FAILED', 'Request does not match schema'));
  else sendError(reply, error);
}
export function notFoundHandler(_request: FastifyRequest, reply: FastifyReply): void {
  sendError(reply, new ApiError(404, 'NOT_FOUND', 'Resource not found'));
}
export function configureFoundation(
  server: FastifyInstance,
  options: { ready(): Promise<boolean>; contractProbe?: boolean; cursorSecret?: string },
) {
  server.addHook('onRequest', async (request, reply) => {
    const provided = request.headers['x-correlation-id'];
    reply.header(
      'x-correlation-id',
      typeof provided === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(provided)
        ? provided
        : randomUUID(),
    );
    reply.header('cache-control', 'no-store');
  });
  server.get('/ready', async (_request, reply) => {
    let ready = false;
    try {
      ready = await options.ready();
    } catch {
      /* Readiness is false without leaking infrastructure errors. */
    }
    return reply
      .code(ready ? 200 : 503)
      .send({ status: ready ? 'ready' : 'not_ready', service: 'vega-api' });
  });
  if (!options.contractProbe) return;
  // Explicit test-only resource. Never enabled by the normal application entry point.
  const secret = options.cursorSecret;
  if (!secret || secret.length < 32)
    throw new Error('Contract cursor secret must contain at least 32 characters');
  let version = 1;
  const items = Array.from({ length: 8 }, (_, index) => ({
    id: String(index + 1).padStart(3, '0'),
    name: `Item ${index + 1}`,
  }));
  const encode = (after: string) => {
    const body = Buffer.from(JSON.stringify({ after, version })).toString('base64url');
    return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
  };
  const decode = (cursor: string) => {
    const [body, signature, ...rest] = cursor.split('.');
    if (!body || !signature || rest.length)
      throw new ApiError(422, 'INVALID_CURSOR', 'Invalid cursor');
    const expected = createHmac('sha256', secret).update(body).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new ApiError(422, 'INVALID_CURSOR', 'Invalid cursor');
    let value: { after?: unknown; version?: unknown };
    try {
      value = JSON.parse(Buffer.from(body, 'base64url').toString()) as typeof value;
    } catch {
      throw new ApiError(422, 'INVALID_CURSOR', 'Invalid cursor');
    }
    if (typeof value.after !== 'string' || !/^\d{3}$/.test(value.after))
      throw new ApiError(422, 'INVALID_CURSOR', 'Invalid cursor');
    if (value.version !== version)
      throw new ApiError(409, 'CURSOR_EXPIRED', 'Restart listing after resource changes');
    return value.after;
  };
  const authorize = async (request: FastifyRequest) => {
    if (request.headers.authorization !== 'Bearer contract-test')
      throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
  };
  server.get<{ Querystring: { limit?: string; cursor?: string } }>(
    '/__contract/resources',
    {
      preHandler: authorize,
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'string', pattern: '^[1-9][0-9]{0,2}$', default: '50' },
            cursor: { type: 'string', maxLength: 512 },
          },
        },
      },
    },
    async (request, reply) => {
      const after = request.query.cursor ? decode(request.query.cursor) : '';
      const limit = Number(request.query.limit ?? '50');
      if (limit > 200) throw new ApiError(422, 'INVALID_LIMIT', 'Limit must be between 1 and 200');
      const remaining = items.filter((item) => item.id > after);
      const page = remaining.slice(0, limit);
      reply.header('etag', `"v${version}"`);
      return {
        items: page,
        next_cursor: remaining.length > limit ? encode(page[page.length - 1]!.id) : null,
      };
    },
  );
  server.patch<{ Params: { id: string }; Body: { name: string } }>(
    '/__contract/resources/:id',
    {
      preHandler: authorize,
      schema: {
        body: {
          type: 'object',
          required: ['name'],
          additionalProperties: false,
          properties: { name: { type: 'string', minLength: 1, maxLength: 100 } },
        },
      },
    },
    async (request, reply) => {
      const item = items.find((item) => item.id === request.params.id);
      if (!item) throw new ApiError(404, 'NOT_FOUND', 'Resource not found');
      requireMatch(request, version);
      if (items.some((other) => other !== item && other.name === request.body.name))
        throw new ApiError(409, 'NAME_CONFLICT', 'Name already exists');
      item.name = request.body.name;
      version++;
      reply.header('etag', `"v${version}"`);
      return item;
    },
  );
  let calls = 0;
  server.get('/__contract/rate-limit', { preHandler: authorize }, async (_request, reply) => {
    if (++calls > 2) {
      reply.header('retry-after', '60');
      throw new ApiError(429, 'RATE_LIMITED', 'Try again later');
    }
    return { remaining: 2 - calls };
  });
}
