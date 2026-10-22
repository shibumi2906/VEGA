import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, validateImageSpec, type ImageEditSpec } from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { Rights } from '../rights/service.js';
import { AssetScanner, DockerScanner } from '../assets/scanner.js';
import { digest } from '../assets/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class ImageEdits {
  readonly runner = new DockerScanner('vega-converter:local', 30000, 24 * 1024 * 1024, {
    memory: '256m',
    tmpfs: '/tmp:rw,noexec,nosuid,size=1048576',
    pids: '32',
  });
  constructor(readonly rights: Rights) {}
  get assets() {
    return this.rights.uploads;
  }
  async source(c: PoolClient, actor: Actor, projectId: string, id: string) {
    const version = await this.rights.version(c, actor, id);
    if (version.project_id !== projectId)
      throw new IdentityError(422, 'IMAGE_SOURCE_SCOPE_INVALID');
    const upload = await this.assets.downloadable(actor, version.upload_id);
    if (upload.mime !== 'image/png') throw new IdentityError(422, 'IMAGE_PNG_REQUIRED');
    const bytes = await this.assets.storage.get(upload.final_key!);
    if (digest(bytes) !== upload.expected_hash)
      throw new IdentityError(409, 'IMAGE_SOURCE_HASH_INVALID');
    return { version, bytes, hash: upload.expected_hash, uploadId: upload.id };
  }
  save(
    actor: Actor,
    projectId: string,
    input: { key: string; sourceVersionId: string; spec: ImageEditSpec },
  ) {
    validateImageSpec(input.spec);
    return this.assets.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.assets.projects.loadActive(c, actor, projectId, 'works.write', true);
        const requestHash = contentHash(canonicalJson(input));
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,98))', [input.key]);
        const prior = (
          await c.query(
            'SELECT id,request_hash,result FROM image_edits WHERE organization_id=$1 AND project_id=$2 AND request_key=$3',
            [actor.organizationId, projectId, input.key],
          )
        ).rows[0];
        if (prior) {
          if (prior.request_hash !== requestHash) throw new IdentityError(409, 'IMAGE_KEY_REUSED');
          return { id: prior.id, ...prior.result };
        }
        const source = await this.source(c, actor, projectId, input.sourceVersionId),
          layers: Record<string, string> = {};
        for (const op of input.spec.operations)
          if (op.type === 'layer' && !layers[op.assetVersionId]) {
            if (Object.keys(layers).length >= 10) throw new IdentityError(422, 'IMAGE_LAYER_LIMIT');
            layers[op.assetVersionId] = (
              await this.source(c, actor, projectId, op.assetVersionId)
            ).bytes.toString('base64');
          }
        const rendered = await this.runner.run({
          operation: 'edit_image',
          bytes: source.bytes.toString('base64'),
          spec: input.spec,
          layers,
        });
        if (typeof rendered.bytes !== 'string' || typeof rendered.mask !== 'string')
          throw new IdentityError(422, 'IMAGE_RENDER_REJECTED');
        const bytes = Buffer.from(rendered.bytes, 'base64'),
          hash = digest(bytes);
        const upload = await this.assets.create(actor, projectId, {
          filename: 'image-edit.png',
          mime: 'image/png',
          hash,
          size: bytes.length,
        });
        async function* body() {
          yield bytes;
        }
        await this.assets.upload(actor, upload.id, body());
        await this.assets.finalize(actor, upload.id, hash);
        if (
          (await new AssetScanner(this.assets, new DockerScanner()).scan(actor, upload.id))
            .state !== 'clean'
        )
          throw new IdentityError(422, 'IMAGE_OUTPUT_REJECTED');
        const id = randomUUID(),
          version = await this.rights.addAsset(
            actor,
            upload.id,
            'Edited image',
            { sourceVersionId: input.sourceVersionId, editId: id, operationStack: input.spec },
            source.version.asset_id,
          );
        const metadata = { ...rendered };
        delete metadata.bytes;
        const result = {
          ...metadata,
          sourceHash: source.hash,
          hash,
          resultVersionId: version.versionId,
          assetId: version.id,
          uploadId: upload.id,
          sourceVersionId: input.sourceVersionId,
        };
        await c.query(
          'INSERT INTO image_edits(id,organization_id,project_id,request_key,request_hash,source_version_id,result_version_id,spec,result,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [
            id,
            actor.organizationId,
            projectId,
            input.key,
            requestHash,
            input.sourceVersionId,
            version.versionId,
            JSON.stringify(input.spec),
            JSON.stringify(result),
            actor.userId,
          ],
        );
        return { id, ...result };
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.assets.projects.run(actor, async (c) => {
      await this.assets.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query(
          'SELECT * FROM image_edits WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'IMAGE_EDIT_NOT_FOUND');
      await this.source(c, actor, projectId, row.source_version_id);
      return { id: row.id, sourceVersionId: row.source_version_id, spec: row.spec, ...row.result };
    });
  }
}
