import type { FastifyRequest } from 'fastify';
import type { Actor, IdentityService } from '@vega/application';
import { ApiError } from './foundation.js';
export const sessionCookie = '__Host-vega_session';
export class SessionGuard {
  constructor(private readonly identity: IdentityService) {}
  origin(request: FastifyRequest): void {
    if (request.headers.origin !== this.identity.config.publicOrigin)
      throw new ApiError(403, 'ORIGIN_REJECTED', 'Request origin is not allowed');
  }
  token(request: FastifyRequest): string {
    const tokens = (request.headers.cookie ?? '')
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.startsWith(sessionCookie + '='));
    if (tokens.length !== 1) throw new ApiError(401, 'SESSION_REQUIRED', 'Sign in required');
    return tokens[0]!.slice(sessionCookie.length + 1);
  }
  async authorize(
    request: FastifyRequest,
    mutation: boolean,
    allowPendingMfa = false,
  ): Promise<Actor> {
    if (mutation) this.origin(request);
    const token = this.token(request);
    const actor = await this.identity.authenticate(token, allowPendingMfa);
    if (mutation) {
      const csrf = request.headers['x-csrf-token'];
      this.identity.checkCsrf(token, typeof csrf === 'string' ? csrf : undefined);
    }
    return actor;
  }
}
