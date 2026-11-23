import { withOperation } from '@vega/observability';
import { IdentityError, type Actor, type IdentityService } from '@vega/application';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from '../../http/foundation.js';
import { SessionGuard, sessionCookie } from '../../http/auth.guard.js';
import { identitySchemas } from './generated-schemas.js';
const field = (request: FastifyRequest, key: string) =>
  (request.body as Record<string, string>)[key]!;
export function configureIdentity(server: FastifyInstance, identity: IdentityService): void {
  const guard = new SessionGuard(identity);
  type Context = { request: FastifyRequest; reply: FastifyReply; actor: Actor | null };
  const route = (
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    schemaName: keyof typeof identitySchemas | null,
    privateRoute: boolean,
    work: (context: Context) => Promise<unknown>,
  ) => {
    server.route({
      method,
      url: '/v1/identity' + path,
      schema: {
        ...(schemaName ? { body: identitySchemas[schemaName] } : {}),
        ...(path.includes(':id')
          ? {
              params: {
                type: 'object',
                required: ['id'],
                properties: { id: { type: 'string', format: 'uuid' } },
              },
            }
          : {}),
      },
      preValidation: async (request) => {
        if (method !== 'GET') guard.origin(request);
      },
      handler: async (request, reply) => {
        try {
          if (!privateRoute && ['/invitations/accept', '/password/reset'].includes(path))
            await identity.limitPublicLink(path, request.ip);
          return await withOperation(
            { correlationId: String(reply.getHeader('x-correlation-id')) },
            async () =>
              work({
                request,
                reply,
                actor: privateRoute
                  ? await guard.authorize(
                      request,
                      method !== 'GET',
                      path.startsWith('/mfa/') ||
                        ['/session', '/logout', '/logout-all'].includes(path),
                    )
                  : null,
              }),
          );
        } catch (error) {
          if (error instanceof IdentityError) {
            if (error.status === 429)
              reply.header('retry-after', String(Math.ceil(identity.config.rateWindowMs / 1000)));
            throw new ApiError(
              error.status,
              error.code,
              error.status === 401 ? 'Sign in required or credentials invalid' : error.code,
            );
          }
          if (
            error instanceof Error &&
            ['INVALID_EMAIL', 'PASSWORD_LENGTH'].includes(error.message)
          )
            throw new ApiError(422, error.message, 'Check email or password length');
          throw error;
        }
      },
    });
  };
  route('POST', '/login', 'Login', false, async ({ request, reply }) => {
    const session = await identity.login(
      field(request, 'email'),
      field(request, 'password'),
      request.ip,
      field(request, 'device') || 'Browser',
    );
    reply.header(
      'set-cookie',
      `${sessionCookie}=${session.token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(identity.config.absoluteTtlMs / 1000)}`,
    );
    return { userId: session.userId, csrfToken: session.csrfToken };
  });
  route('GET', '/session', null, true, async ({ request, actor }) => ({
    ...actor,
    ...(identity.config.localWorkspace ? { localWorkspace: true } : {}),
    csrfToken: identity.csrf(guard.token(request)),
  }));
  route('GET', '/sessions', null, true, async ({ actor }) => ({
    items: await identity.sessions(actor!),
  }));
  route('DELETE', '/sessions/:id', null, true, async ({ request, reply, actor }) => {
    await identity.revokeSession(actor!, (request.params as { id: string }).id);
    return reply.code(204).send();
  });
  for (const all of [false, true])
    route('POST', all ? '/logout-all' : '/logout', 'Empty', true, async ({ reply, actor }) => {
      await identity.logout(actor!, all);
      reply.header(
        'set-cookie',
        `${sessionCookie}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`,
      );
      return reply.code(204).send();
    });
  route('POST', '/invitations', 'Invite', true, async ({ request, reply, actor }) =>
    reply.code(201).send(await identity.invite(actor!, field(request, 'email'))),
  );
  route('GET', '/invitations', null, true, async ({ actor }) => ({
    items: await identity.invitations(actor!),
  }));
  route('DELETE', '/invitations/:id', null, true, async ({ request, reply, actor }) => {
    await identity.revokeInvitation(actor!, (request.params as { id: string }).id);
    return reply.code(204).send();
  });
  route('POST', '/invitations/accept', 'AcceptInvitation', false, async ({ request, reply }) => {
    await identity.acceptInvitation(field(request, 'token'), field(request, 'password'));
    return reply.code(204).send();
  });
  route('POST', '/users/:id/block', 'Empty', true, async ({ request, reply, actor }) => {
    await identity.blockUser(actor!, (request.params as { id: string }).id);
    return reply.code(204).send();
  });
  route('POST', '/password/reset-request', 'ResetRequest', false, async ({ request, reply }) => {
    await identity.requestReset(field(request, 'email'), request.ip);
    return reply.code(202).send({ message: 'If the account is eligible, an email will be sent.' });
  });
  route('POST', '/password/reset', 'ResetPassword', false, async ({ request, reply }) => {
    await identity.resetPassword(field(request, 'token'), field(request, 'password'));
    return reply.code(204).send();
  });
  route('POST', '/password/change', 'ChangePassword', true, async ({ request, reply, actor }) => {
    await identity.changePassword(
      actor!,
      field(request, 'currentPassword'),
      field(request, 'password'),
    );
    return reply.code(204).send();
  });
  route(
    'POST',
    '/email/change-request',
    'EmailChangeRequest',
    true,
    async ({ request, reply, actor }) => {
      await identity.requestEmailChange(
        actor!,
        field(request, 'email'),
        field(request, 'currentPassword'),
      );
      return reply.code(202).send({ message: 'Check the new mailbox to confirm the change.' });
    },
  );
  route(
    'POST',
    '/email/change-confirm',
    'ConfirmEmailChange',
    true,
    async ({ request, reply, actor }) => {
      await identity.confirmEmailChange(actor!, field(request, 'token'));
      return reply.code(204).send();
    },
  );
  route('GET', '/mfa/status', null, true, async ({ actor }) => identity.mfaStatus(actor!));
  route('POST', '/mfa/enroll', 'MfaEnroll', true, async ({ actor, request }) =>
    identity.enrollMfa(actor!, field(request, 'password')),
  );
  route('POST', '/mfa/confirm', 'MfaCode', true, async ({ actor, request }) =>
    identity.confirmMfa(actor!, field(request, 'code')),
  );
  route('POST', '/mfa/challenge', 'MfaCode', true, async ({ actor, request, reply }) => {
    await identity.challengeMfa(actor!, field(request, 'code'));
    return reply.code(204).send();
  });
  route('GET', '/members', null, true, async ({ actor }) => ({
    items: await identity.members(actor!),
  }));
}
