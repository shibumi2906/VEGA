import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { IdentityError, type Assets, type IdentityService } from '@vega/application';
import type { FastifyInstance } from 'fastify';
import { SessionGuard } from '../../http/auth.guard.js';
import { ApiError } from '../../http/foundation.js';
import { idParams } from '../../http/private-routes.js';
export function configureDownloads(
  server: FastifyInstance,
  identity: IdentityService,
  assets: Assets,
) {
  const guard = new SessionGuard(identity);
  server.get(
    '/v1/assets/:id/download',
    { schema: { params: idParams } },
    async (request, reply) => {
      try {
        const actor = await guard.authorize(request, false),
          id = (request.params as { id: string }).id;
        const r = await assets.downloadable(actor, id);
        const bytes = await assets.storage.get(r.final_key!);
        let start = 0,
          end = bytes.length - 1;
        const range = request.headers.range;
        if (range) {
          const m = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (!m || (!m[1] && !m[2])) throw new ApiError(416, 'RANGE_INVALID', 'Invalid range');
          if (!m[1]) start = Math.max(0, bytes.length - Number(m[2]));
          else {
            start = Number(m[1]);
            if (m[2]) end = Math.min(end, Number(m[2]));
          }
          if (
            !Number.isSafeInteger(start) ||
            !Number.isSafeInteger(end) ||
            start > end ||
            start >= bytes.length
          )
            throw new ApiError(416, 'RANGE_INVALID', 'Invalid range');
          reply.code(206).header('content-range', `bytes ${start}-${end}/${bytes.length}`);
        }
        reply
          .header('content-type', 'application/octet-stream')
          .header('x-content-type-options', 'nosniff')
          .header('cache-control', 'private, no-store')
          .header('accept-ranges', 'bytes')
          .header('content-length', end - start + 1)
          .header(
            'content-disposition',
            `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(r.filename).replace(/'/g, '%27')}`,
          );
        const stream = Readable.from(
          (async function* () {
            for (let offset = start; offset <= end; offset += 16384) {
              yield bytes.subarray(offset, Math.min(offset + 16384, end + 1));
              await delay(2);
            }
          })(),
        );
        let checking = false;
        const timer = setInterval(() => {
          if (checking) return;
          checking = true;
          void (async () => {
            try {
              const current = await guard.authorize(request, false);
              await assets.downloadable(current, id);
            } catch {
              stream.destroy(new Error('DOWNLOAD_ACCESS_REVOKED'));
            } finally {
              checking = false;
            }
          })();
        }, 100);
        timer.unref();
        const cleanup = () => clearInterval(timer);
        stream.once('close', cleanup);
        stream.once('end', cleanup);
        reply.raw.once('close', () => {
          cleanup();
          stream.destroy();
        });
        return reply.send(stream);
      } catch (error) {
        if (error instanceof IdentityError)
          throw new ApiError(error.status, error.code, error.code);
        throw error;
      }
    },
  );
}
