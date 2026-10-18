import * as Y from 'yjs';
import { loadRecent, saveRecent, type BufferedRoom } from './buffer.js';
export interface TextNode {
  id: string;
  parentId: string | null;
  kind: string;
  position: number;
  data: Record<string, unknown>;
  text?: string;
}
const base64 = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
const bytes = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
export class TextSyncClient {
  sequence = 0;
  version = 1;
  readonly doc = new Y.Doc();
  private socket: WebSocket | null = null;
  private pending: BufferedRoom['pending'] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private blocked = false;
  private backoff = 250;
  private saving = Promise.resolve();
  private initialized = false;
  private ready = false;
  private inFlight: string | null = null;
  private recovery: BufferedRoom | null = null;
  private readonly offline = () => this.socket?.close();
  private readonly online = () => {
    if (this.timer) clearTimeout(this.timer);
    if (this.socket?.readyState !== WebSocket.OPEN) this.connect();
  };
  constructor(
    readonly url: string,
    readonly key: string,
    readonly epoch: string,
    readonly nodes: TextNode[],
    readonly changed: () => void,
    readonly status: (s: string) => void,
    readonly presence: (s: string) => void = () => {},
  ) {
    for (const node of nodes) this.doc.getText(node.id);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'local') return;
      this.pending.push({ messageId: crypto.randomUUID(), update: base64(update) });
      this.status('Локальный буфер · ожидание облака');
      this.saving = this.saving
        .then(() => this.persist())
        .then(() => this.flush())
        .catch((e) => {
          this.blocked = true;
          this.status(String(e) + ' · экспортируйте буфер');
        });
    });
  }
  async start() {
    window.addEventListener('offline', this.offline);
    window.addEventListener('online', this.online);
    try {
      const saved = await loadRecent(this.key);
      if (saved) {
        if (saved.epoch !== this.epoch) {
          this.recovery = saved;
          this.blocked = true;
          this.status('Эпоха изменилась · старый буфер доступен для экспорта');
          return;
        }
        Y.applyUpdate(this.doc, new Uint8Array(saved.state), 'remote');
        this.pending = saved.pending;
        this.initialized = true;
        this.changed();
      }
    } catch (e) {
      this.status(String(e));
      this.blocked = true;
      return;
    }
    if (!this.closed) this.connect();
  }
  private connect() {
    if (this.closed || this.blocked) return;
    if (!navigator.onLine) {
      this.status('Нет сети · локальный буфер');
      return;
    }
    this.status(this.pending.length ? 'Буфер · переподключение' : 'Подключение к облаку');
    const ws = new WebSocket(this.url);
    this.socket = ws;
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(String(e.data)) as {
          type: string;
          code?: string;
          epoch: string;
          update: string;
          sequence: number;
          version: number;
          nodes: TextNode[];
          ack?: { messageId: string };
          userId?: string;
          nodeId?: string;
        };
        if (m.type === 'error') {
          this.blocked = true;
          this.status((m.code ?? 'SYNC_FAILED') + ' · буфер сохранён для экспорта');
          ws.close();
          return;
        }
        if (m.type === 'presence' || m.type === 'presence-left') {
          this.presence(
            m.type === 'presence' ? `Участник ${m.userId} · ${m.nodeId}` : 'Участник вышел',
          );
          return;
        }
        if (m.type !== 'sync' || m.epoch !== this.epoch) throw new Error('STALE_EPOCH');
        this.sequence = m.sequence;
        this.version = m.version;
        if (m.nodes) {
          this.nodes.splice(0, this.nodes.length, ...m.nodes);
          for (const n of m.nodes) this.doc.getText(n.id);
        }
        Y.applyUpdate(this.doc, bytes(m.update), 'remote');
        this.initialized = true;
        this.ready = true;
        this.backoff = 250;
        if (m.ack) {
          this.pending = this.pending.filter((p) => p.messageId !== m.ack!.messageId);
          if (this.inFlight === m.ack.messageId) this.inFlight = null;
        }
        this.saving = this.saving
          .then(() => this.persist())
          .then(() => {
            this.status(
              this.pending.length
                ? 'Локальный буфер · ожидание ACK'
                : `В облаке · sequence ${m.sequence}`,
            );
            this.changed();
            this.flush();
          })
          .catch((e) => {
            this.blocked = true;
            this.status(String(e));
          });
      } catch (error) {
        this.blocked = true;
        this.status(String(error) + ' · экспортируйте буфер');
        ws.close();
      }
    };
    ws.onclose = () => {
      this.ready = false;
      this.inFlight = null;
      if (!this.closed && !this.blocked) {
        this.status('Нет соединения · локальный буфер');
        this.timer = setTimeout(() => this.connect(), this.backoff);
        this.backoff = Math.min(8000, this.backoff * 2);
      }
    };
    ws.onerror = () => this.status('Облако недоступно · локальный буфер');
  }
  private flush() {
    if (!this.ready || this.socket?.readyState !== WebSocket.OPEN || this.blocked) return;
    if (this.inFlight) return;
    const p = this.pending[0];
    if (p) {
      this.inFlight = p.messageId;
      this.socket.send(JSON.stringify({ type: 'update', ...p }));
    }
  }
  private persist() {
    return saveRecent(this.key, {
      epoch: this.epoch,
      state: Array.from(Y.encodeStateAsUpdate(this.doc)),
      pending: this.pending,
      expires: Date.now() + 24 * 3600000,
    });
  }
  setText(id: string, value: string) {
    if (this.blocked || !this.initialized) throw new Error('SYNC_NOT_READY');
    const t = this.doc.getText(id),
      old = t.toString();
    let start = 0;
    while (start < old.length && start < value.length && old[start] === value[start]) start++;
    let end = 0;
    while (
      end < old.length - start &&
      end < value.length - start &&
      old[old.length - end - 1] === value[value.length - end - 1]
    )
      end++;
    this.doc.transact(() => {
      t.delete(start, old.length - start - end);
      t.insert(start, value.slice(start, value.length - end));
    }, 'local');
  }
  sendPresence(nodeId: string, offset: number) {
    if (this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify({ type: 'presence', nodeId, offset }));
  }
  exportLocal() {
    if (this.recovery) return JSON.stringify({ recovery: true, ...this.recovery });
    return JSON.stringify({
      epoch: this.epoch,
      nodes: this.nodes.map((n) => ({ ...n, text: this.doc.getText(n.id).toString() })),
      pending: this.pending,
    });
  }
  close() {
    window.removeEventListener('offline', this.offline);
    window.removeEventListener('online', this.online);
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.socket?.close();
    this.socket = null;
    this.doc.destroy();
  }
}
