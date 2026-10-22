import { randomUUID } from 'node:crypto';
import { Rights } from '../rights/service.js';
import { DockerScanner } from '../assets/scanner.js';
import { digest } from '../assets/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export interface MediaMetadata {
  durationSeconds: number;
  streams: {
    codec_type: string;
    codec_name: string;
    width?: number;
    height?: number;
    avg_frame_rate?: string;
    sample_rate?: string;
    channels?: number;
  }[];
}
export class MediaSources {
  readonly runner = new DockerScanner('vega-media:local', 60000, 24 * 1024 * 1024, {
    memory: '512m',
    tmpfs: '/tmp:rw,noexec,nosuid,size=67108864',
    pids: '64',
  });
  constructor(readonly rights: Rights) {}
  get projects() {
    return this.rights.uploads.projects;
  }
  async import(actor: Actor, projectId: string, versionId: string) {
    await this.projects.run(actor, (c) =>
      this.projects.loadActive(c, actor, projectId, 'works.write'),
    );
    const master = await this.master(actor, projectId, versionId);
    if (!['video/mp4', 'audio/wav'].includes(master.mime))
      throw new IdentityError(422, 'MEDIA_MIME_UNSUPPORTED');
    const result = await this.runner.run({
      operation: 'media_import',
      bytes: master.bytes.toString('base64'),
      mime: master.mime,
    });
    if (
      typeof result.proxy !== 'string' ||
      typeof result.toolchain !== 'string' ||
      !result.metadata
    )
      throw new IdentityError(422, 'MEDIA_PROBE_TRANSCODE_FAILED');
    const proxy = Buffer.from(result.proxy, 'base64');
    if (!proxy.length || proxy.length > 16777216)
      throw new IdentityError(422, 'MEDIA_PROXY_INVALID');
    return this.projects.run(actor, async (c) => {
      await this.projects.loadActive(c, actor, projectId, 'works.write');
      const id = randomUUID();
      await c.query(
        'INSERT INTO media_sources(id,organization_id,project_id,original_version_id,original_hash,proxy,proxy_mime,metadata,toolchain,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [
          id,
          actor.organizationId,
          projectId,
          versionId,
          master.hash,
          proxy,
          result.proxyMime,
          JSON.stringify(result.metadata),
          result.toolchain,
          actor.userId,
        ],
      );
      return {
        id,
        originalVersionId: versionId,
        originalHash: master.hash,
        proxyHash: digest(proxy),
        metadata: result.metadata,
        toolchain: result.toolchain,
      };
    });
  }
  async master(actor: Actor, projectId: string, versionId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const a = await this.rights.version(c, actor, versionId);
      if (a.project_id !== projectId) throw new IdentityError(422, 'MEDIA_SOURCE_SCOPE_INVALID');
      const u = await this.rights.uploads.downloadable(actor, a.upload_id),
        bytes = await this.rights.uploads.storage.get(u.final_key!);
      if (digest(bytes) !== u.expected_hash)
        throw new IdentityError(409, 'MEDIA_MASTER_HASH_CONFLICT');
      return { bytes, hash: u.expected_hash, mime: u.mime };
    });
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<{
          id: string;
          original_version_id: string;
          original_hash: string;
          proxy: Buffer;
          proxy_hash: string;
          proxy_mime: string;
          metadata: MediaMetadata;
          toolchain: string;
        }>('SELECT * FROM media_sources WHERE organization_id=$1 AND project_id=$2 AND id=$3', [
          actor.organizationId,
          projectId,
          id,
        ])
      ).rows[0];
      if (!row) throw new IdentityError(404, 'MEDIA_SOURCE_NOT_FOUND');
      await this.master(actor, projectId, row.original_version_id);
      return row;
    });
  }
}
