import { createHash } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { Collaboration, type IdentityService } from '@vega/application';
import type { WorkScope } from '@vega/persistence';
/** Bounded RFC6455 JSON transport. Fragmented/binary/compressed messages are rejected. */
export function attachCollaboration(
  server: Server,
  identity: IdentityService,
  service: Collaboration,
) {
  const sockets = new Set<Duplex>();
  const roomWrites = new Map<string, { pending: number; started: number }>();
  server.on('upgrade', (request, socket, head) => {
    void connect(request, socket, head);
  });
  server.on('close', () => {
    for (const s of sockets) s.destroy();
  });
  async function connect(request: IncomingMessage, socket: Duplex, head: Buffer) {
    let timer: ReturnType<typeof setInterval> | undefined;
    try {
      const url = new URL(request.url ?? '/', identity.config.publicOrigin);
      if (url.pathname !== '/v1/collaboration') throw new Error('NOT_FOUND');
      if (
        request.headers.origin !== identity.config.publicOrigin ||
        request.headers['sec-websocket-version'] !== '13' ||
        request.headers.upgrade?.toLowerCase() !== 'websocket'
      )
        throw new Error('ORIGIN_REJECTED');
      const key = request.headers['sec-websocket-key'];
      if (typeof key !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(key))
        throw new Error('HANDSHAKE_INVALID');
      const cookies = (request.headers.cookie ?? '')
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.startsWith('__Host-vega_session='));
      if (cookies.length !== 1) throw new Error('SESSION_REQUIRED');
      const token = cookies[0]!.slice('__Host-vega_session='.length);
      const scope: WorkScope = {
        organizationId: '',
        projectId: url.searchParams.get('projectId') ?? '',
        workId: url.searchParams.get('workId') ?? '',
        branchId: url.searchParams.get('branchId') ?? '',
      };
      if (![scope.projectId, scope.workId, scope.branchId].every((x) => /^[0-9a-f-]{36}$/.test(x)))
        throw new Error('SCOPE_INVALID');
      const actor = await identity.authenticate(token);
      scope.organizationId = actor.organizationId;
      const input = {
        documentId: url.searchParams.get('documentId') ?? '',
        epoch: url.searchParams.get('epoch') ?? '',
      };
      const initial = await service.exchange(actor, scope, input);
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
          createHash('sha1')
            .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
            .digest('base64') +
          '\r\n\r\n',
      );
      sockets.add(socket);
      const send = (body: unknown) => {
        if (socket.destroyed) return;
        const bytes = Buffer.from(JSON.stringify(body));
        const header =
          bytes.length < 126
            ? Buffer.from([0x81, bytes.length])
            : bytes.length < 65536
              ? Buffer.from([0x81, 126, bytes.length >> 8, bytes.length & 255])
              : Buffer.from([
                  0x81,
                  127,
                  0,
                  0,
                  0,
                  0,
                  (bytes.length >>> 24) & 255,
                  (bytes.length >>> 16) & 255,
                  (bytes.length >>> 8) & 255,
                  bytes.length & 255,
                ]);
        socket.write(Buffer.concat([header, bytes]));
      };
      send({ type: 'sync', ...initial });
      let pending = Buffer.alloc(0),
        chain = Promise.resolve(),
        lastSeen = Date.now(),
        lastSequence = initial.sequence,
        lastVersion = initial.version;
      const fail = (error: unknown) => {
        if (socket.destroyed) return;
        send({ type: 'error', code: error instanceof Error ? error.message : 'SYNC_FAILED' });
        socket.end(Buffer.from([0x88, 2, 0x03, 0xf0]));
      };
      const processMessage = async (bytes: Buffer) => {
        if (socket.destroyed) return;
        // Reauthenticate on every message; a connected socket grants no continuing authority.
        const current = await identity.authenticate(token);
        if (socket.destroyed) return;
        const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as Record<
          string,
          unknown
        >;
        if (value.type === 'presence') {
          if (
            typeof value.nodeId !== 'string' ||
            !Number.isInteger(value.offset) ||
            Number(value.offset) < 0 ||
            Number(value.offset) > 1000000
          )
            throw new Error('PRESENCE_INVALID');
          const result = await service.exchange(current, scope, input);
          if (!result.nodes.some((n) => n.id === value.nodeId)) throw new Error('PRESENCE_INVALID');
          // Presence is server-authored, expires with the connection and is never persisted.
          const event = {
            type: 'presence',
            userId: current.userId,
            nodeId: value.nodeId,
            offset: value.offset,
          };
          for (const peer of peers) if (peer.scope === room) peer.send(event);
          return;
        }
        if (value.type !== 'sync' && value.type !== 'update') throw new Error('MESSAGE_INVALID');
        if (Object.keys(value).some((k) => !['type', 'vector', 'messageId', 'update'].includes(k)))
          throw new Error('MESSAGE_INVALID');
        if (
          (value.vector !== undefined && typeof value.vector !== 'string') ||
          (value.update !== undefined && typeof value.update !== 'string') ||
          (value.messageId !== undefined && typeof value.messageId !== 'string') ||
          (value.type === 'update' && (!value.update || !value.messageId))
        )
          throw new Error('MESSAGE_INVALID');
        const result = await service.exchange(current, scope, {
          ...input,
          ...(typeof value.vector === 'string' ? { vector: value.vector } : {}),
          ...(typeof value.update === 'string'
            ? { update: value.update, messageId: value.messageId as string }
            : {}),
        });
        lastSequence = result.sequence;
        send({ type: 'sync', ...result });
        if (result.ack)
          for (const peer of peers) if (peer.scope === room && peer.socket !== socket) peer.wake();
      };
      const consume = (chunk: Buffer) => {
        pending = Buffer.concat([pending, chunk]);
        if (pending.length > 131072) {
          fail(new Error('FRAME_LIMIT'));
          return;
        }
        while (pending.length >= 2) {
          const first = pending[0]!,
            second = pending[1]!;
          if (first === 0x88) {
            socket.end(Buffer.from([0x88, 0]));
            return;
          }
          if ((first !== 0x81 && first !== 0x89 && first !== 0x8a) || !(second & 128)) {
            fail(new Error('FRAME_UNSUPPORTED'));
            return;
          }
          let size = second & 127,
            offset = 2;
          if (size === 127) {
            fail(new Error('FRAME_LIMIT'));
            return;
          }
          if (size === 126) {
            if (pending.length < 4) return;
            size = pending.readUInt16BE(2);
            offset = 4;
          }
          if ((first === 0x89 || first === 0x8a) && size > 125) {
            fail(new Error('FRAME_INVALID'));
            return;
          }
          if (pending.length < offset + 4 + size) return;
          const mask = pending.subarray(offset, offset + 4),
            data = Buffer.from(pending.subarray(offset + 4, offset + 4 + size));
          for (let i = 0; i < data.length; i++) data[i] = data[i]! ^ mask[i % 4]!;
          pending = pending.subarray(offset + 4 + size);
          lastSeen = Date.now();
          if (first === 0x89) {
            socket.write(Buffer.concat([Buffer.from([0x8a, size]), data]));
            continue;
          }
          if (first === 0x8a) continue;
          let updateQueued = false;
          try {
            updateQueued =
              (JSON.parse(data.toString('utf8')) as { type?: unknown } | null)?.type === 'update';
          } catch {
            /* The authenticated decoder reports malformed frames. */
          }
          if (updateQueued) {
            const state = roomWrites.get(room) ?? { pending: 0, started: Date.now() };
            if (!state.pending) state.started = Date.now();
            state.pending++;
            roomWrites.set(room, state);
          }
          chain = chain
            .then(() => processMessage(data))
            .catch(fail)
            .finally(() => {
              if (updateQueued) {
                const state = roomWrites.get(room);
                if (state && !--state.pending) roomWrites.delete(room);
              }
            });
        }
      };
      const room = [scope.organizationId, input.documentId, input.epoch].join(':');
      let wakeQueued = false;
      let wakeTimer: ReturnType<typeof setTimeout> | undefined;
      let wakeDeadline = 0;
      const enqueueWake = () => {
        wakeTimer = undefined;
        wakeDeadline = 0;
        if (socket.destroyed || wakeQueued) return;
        // Keep polling transactions behind an already queued edit burst. This gate
        // never blocks a connection's message chain or skips fresh authorization.
        // A continuous writer yields to peer catch-up after at most 500 ms.
        const writes = roomWrites.get(room);
        if (writes?.pending && Date.now() - writes.started < 500) {
          wakeTimer = setTimeout(enqueueWake, Math.min(25, 500 - (Date.now() - writes.started)));
          wakeTimer.unref();
          return;
        }
        wakeQueued = true;
        chain = chain
          .then(async () => {
            wakeQueued = false;
            if (socket.destroyed) return;
            const current = await identity.authenticate(token);
            if (socket.destroyed) return;
            const result = await service.exchange(current, scope, input);
            if (result.sequence !== lastSequence || result.version !== lastVersion) {
              lastVersion = result.version;
              lastSequence = result.sequence;
              send({ type: 'sync', ...result });
            }
          })
          .catch(fail);
      };
      // Coalesce a typing burst before opening another authorized database transaction per peer.
      // Idle debounce is bounded at 200 ms; queued writes have the bounded gate above.
      const wake = () => {
        if (socket.destroyed || wakeQueued) return;
        if (!wakeDeadline) wakeDeadline = Date.now() + 200;
        if (wakeTimer) clearTimeout(wakeTimer);
        wakeTimer = setTimeout(enqueueWake, Math.max(0, Math.min(25, wakeDeadline - Date.now())));
        wakeTimer.unref();
      };
      const peer = { scope: room, socket, send, wake };
      peers.add(peer);
      socket.on('data', consume);
      socket.on('error', () => socket.destroy());
      socket.on('close', () => {
        if (timer) clearInterval(timer);
        if (wakeTimer) clearTimeout(wakeTimer);
        sockets.delete(socket);
        peers.delete(peer);
        for (const other of peers)
          if (other.scope === room) other.send({ type: 'presence-left', userId: actor.userId });
      });
      timer = setInterval(() => {
        if (Date.now() - lastSeen > 60000) {
          socket.destroy();
          return;
        }
        wake();
        socket.write(Buffer.from([0x89, 0]));
      }, 2000);
      timer.unref();
      if (head.length) consume(head);
    } catch {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    }
  }
  const peers = new Set<{
    scope: string;
    socket: Duplex;
    send: (value: unknown) => void;
    wake: () => void;
  }>();
  return () => {
    for (const socket of sockets) socket.destroy();
  };
}
