import { randomUUID, createHash } from 'node:crypto';
import type { ObjectStorage } from '@vega/platform';
import { Projects } from '../projects/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
import type { PoolClient } from '@vega/persistence';
export interface Upload {
  id: string;
  organization_id: string;
  project_id: string;
  actor_id: string;
  filename: string;
  mime: string;
  expected_hash: string;
  size: number;
  state: string;
  object_key: string;
  final_key: string | null;
}
export class Assets {
  constructor(
    readonly projects: Projects,
    readonly storage: ObjectStorage,
  ) {}
  async load(c: PoolClient, actor: Actor, id: string, write = false) {
    const row = (
      await c.query<Upload>(
        'SELECT * FROM asset_uploads WHERE id=$1 AND organization_id=$2' +
          (write ? ' FOR UPDATE' : ''),
        [id, actor.organizationId],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'ASSET_NOT_FOUND');
    const p = await this.projects.load(
      c,
      actor,
      row.project_id,
      write ? 'works.write' : 'works.read',
    );
    if (write && p.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
    return row;
  }
  async create(
    actor: Actor,
    projectId: string,
    input: { filename: string; mime: string; hash: string; size: number },
  ) {
    if (
      typeof input.filename !== 'string' ||
      !input.filename.length ||
      input.filename.length > 200 ||
      Array.from(input.filename).some(
        (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 || c === '/' || c === '\\',
      ) ||
      !['text/plain', 'image/png', 'application/zip', 'video/mp4', 'audio/wav'].includes(
        input.mime,
      ) ||
      !/^([a-f0-9]{64})$/.test(input.hash) ||
      !Number.isInteger(input.size) ||
      input.size < 1 ||
      input.size > 16777216
    )
      throw new IdentityError(422, 'UPLOAD_INVALID');
    return this.projects.run(actor, async (c) => {
      const p = await this.projects.load(c, actor, projectId, 'works.write');
      if (p.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      const id = randomUUID();
      await c.query(
        'INSERT INTO asset_uploads(id,organization_id,project_id,actor_id,filename,mime,expected_hash,size,object_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          id,
          actor.organizationId,
          projectId,
          actor.userId,
          input.filename,
          input.mime,
          input.hash,
          input.size,
          'staging/' + id,
        ],
      );
      return { id, state: 'staging' };
    });
  }
  async upload(actor: Actor, id: string, stream: AsyncIterable<Uint8Array>) {
    const info = await this.projects.run(actor, async (c) => {
      const r = await this.load(c, actor, id, true);
      if (r.state !== 'staging' || r.actor_id !== actor.userId)
        throw new IdentityError(409, 'UPLOAD_NOT_STAGING');
      return r;
    });
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > info.size || size > 16777216) throw new IdentityError(413, 'UPLOAD_TOO_LARGE');
      chunks.push(Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks);
    if (
      size !== info.size ||
      digest(bytes) !== info.expected_hash ||
      !matchesMime(bytes, info.mime)
    )
      throw new IdentityError(422, 'UPLOAD_CONTENT_INVALID');
    return this.projects.run(actor, async (c) => {
      const r = await this.load(c, actor, id, true);
      if (r.state !== 'staging') throw new IdentityError(409, 'UPLOAD_NOT_STAGING');
      await this.storage.put(r.object_key, bytes);
      await c.query("UPDATE asset_uploads SET state='uploaded' WHERE id=$1", [id]);
      return { id, state: 'uploaded' };
    });
  }
  async finalize(actor: Actor, id: string, hash: string) {
    return this.projects.run(actor, async (c) => {
      const r = await this.load(c, actor, id, true);
      if (hash !== r.expected_hash) throw new IdentityError(409, 'UPLOAD_CHECKSUM_CONFLICT');
      if (r.final_key) return { id, state: r.state };
      if (r.state !== 'uploaded') throw new IdentityError(409, 'UPLOAD_INCOMPLETE');
      const bytes = await this.storage.get(r.object_key);
      if (digest(bytes) !== hash || bytes.length !== r.size || !matchesMime(bytes, r.mime))
        throw new IdentityError(422, 'UPLOAD_CONTENT_INVALID');
      const key = 'blobs/' + id;
      await this.storage.put(key, bytes);
      await c.query("UPDATE asset_uploads SET final_key=$2,state='quarantined' WHERE id=$1", [
        id,
        key,
      ]);
      return { id, state: 'quarantined' };
    });
  }
  async downloadable(actor: Actor, id: string) {
    return this.projects.run(actor, async (c) => {
      const r = await this.load(c, actor, id);
      if (r.state !== 'clean' || !r.final_key) throw new IdentityError(409, 'ASSET_NOT_CLEAN');
      return r;
    });
  }
  async get(actor: Actor, id: string) {
    return this.projects.run(actor, async (c) => {
      const r = await this.load(c, actor, id);
      return {
        id: r.id,
        projectId: r.project_id,
        filename: r.filename,
        mime: r.mime,
        size: r.size,
        state: r.state,
      };
    });
  }
}
export const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
export function matchesMime(bytes: Buffer, mime: string) {
  if (mime === 'video/mp4') return bytes.length > 12 && bytes.subarray(4, 8).toString() === 'ftyp';
  if (mime === 'audio/wav')
    return (
      bytes.length > 12 &&
      bytes.subarray(0, 4).toString() === 'RIFF' &&
      bytes.subarray(8, 12).toString() === 'WAVE'
    );
  if (mime === 'text/plain') {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return !bytes.includes(0);
    } catch {
      return false;
    }
  }
  if (mime === 'image/png')
    return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return mime === 'application/zip' && bytes.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]));
}
