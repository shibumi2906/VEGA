import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

/** Only the fixed SPA routes and generated asset filenames are served; never arbitrary paths. */
export function configureWeb(server: FastifyInstance, directory: string): void {
  const root = resolve(directory);
  server.get('/fonts/DroidSansMono.ttf', async (_request, reply) =>
    reply.type('font/ttf').send(await readFile(resolve(root, 'fonts', 'DroidSansMono.ttf'))),
  );
  for (const url of [
    '/',
    '/account/invite',
    '/account/bootstrap',
    '/account/reset',
    '/account/email_change',
  ])
    server.get(url, async (_request, reply) =>
      reply
        .header('cache-control', 'no-store')
        .type('text/html; charset=utf-8')
        .send(await readFile(resolve(root, 'index.html'))),
    );
  server.get<{ Params: { asset: string } }>('/assets/:asset', async (request, reply) => {
    const name = request.params.asset;
    if (!/^[A-Za-z0-9_-]+\.(js|css|woff2?)$/.test(name)) return reply.code(404).send();
    const type = name.endsWith('.js')
      ? 'text/javascript'
      : name.endsWith('.css')
        ? 'text/css'
        : 'font/woff2';
    return reply.type(type).send(await readFile(resolve(root, 'assets', name)));
  });
}
