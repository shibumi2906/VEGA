import { digest } from '../assets/service.js';
import { randomUUID } from 'node:crypto';
import { releaseArchive } from './archive.js';
import {
  canonicalJson,
  contentHash,
  productionProfileIssues,
  rightsBlockers,
  editionLocales,
  type LicenseTerms,
} from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { LayoutRenderer, localizationFontBundle } from '@vega/platform';
import { Layouts } from '../layout/service.js';
import { ProductionProfiles } from './profiles/service.js';
import { ReleasePipeline, releaseIssue, type ReleaseIssue } from './preflight/pipeline.js';
import { IndependentPdfInspector } from './preflight/inspector.js';
import { Jobs, type Lease } from '../operations/jobs/service.js';
import { IdentityError, type Actor } from '../identity/service.js';

type Snapshot = Awaited<ReturnType<Releases['snapshot']>>;
interface CheckRow {
  id: string;
  project_id: string;
  layout_id: string;
  profile_id: string;
  manifest: Snapshot['manifest'];
  manifest_hash: string;
  issues: ReleaseIssue[];
}
export class Releases {
  readonly profiles: ProductionProfiles;
  readonly jobs: Jobs;
  constructor(
    readonly layouts: Layouts,
    readonly pipeline = new ReleasePipeline(new IndependentPdfInspector()),
    readonly renderer = new LayoutRenderer(),
  ) {
    this.profiles = new ProductionProfiles(layouts.rights);
    this.jobs = new Jobs(layouts.projects);
  }
  get projects() {
    return this.layouts.projects;
  }
  async snapshot(
    actor: Actor,
    projectId: string,
    layoutId: string,
    profileId: string,
    market: string,
  ) {
    const layout = await this.layouts.get(actor, projectId, layoutId),
      profile = await this.profiles.get(actor, projectId, profileId),
      issues: ReleaseIssue[] = [],
      images: Record<string, string> = {},
      licenses: { assetVersionId: string; licenseId: string; hash: string }[] = [];
    for (const key of productionProfileIssues(profile.document).issues)
      issues.push(
        releaseIssue(
          'PROFILE_INVALID',
          'profile.' + key,
          'Допустимое заданное значение',
          'Не задано или недопустимо',
          'Исправить профиль и запустить preflight',
        ),
      );
    if (profile.document.kind !== 'digital')
      issues.push(
        releaseIssue(
          'PRINT_QUALIFICATION_REQUIRED',
          'profile.kind',
          'Подтверждение типографии 132.2 и полный PDF/X validator',
          profile.document.kind,
          'Для цифрового выпуска выбрать digital; для печати подтвердить профиль',
        ),
      );
    if (profile.document.digitalImage)
      issues.push(
        releaseIssue(
          'DIGITAL_IMAGE_PROFILE_REQUIRES_IMAGE',
          'profile.digitalImage',
          'Профиль цифрового PDF',
          'Профиль отдельного изображения',
          'Выбрать профиль цифрового PDF',
        ),
      );
    if (!editionLocales.includes(layout.document.locale as (typeof editionLocales)[number]))
      issues.push(
        releaseIssue(
          'LOCALE_INVALID',
          'layout.locale',
          'Поддерживаемый язык контента',
          layout.document.locale,
          'Выбрать язык, включая pt-BR/zh-Hans',
        ),
      );
    const size = layout.document.size,
      ps = profile.document.size;
    if (size.width !== ps.widthMm || size.height !== ps.heightMm)
      issues.push(
        releaseIssue(
          'SIZE_MISMATCH',
          'layout.size',
          `${ps.widthMm} × ${ps.heightMm}`,
          `${size.width} × ${size.height}`,
          'Согласовать размеры макета и профиля',
        ),
      );
    if (size.bleed !== ps.bleedMm)
      issues.push(
        releaseIssue(
          'BLEED_MISMATCH',
          'layout.size.bleed',
          String(ps.bleedMm),
          String(size.bleed),
          'Согласовать вылеты',
        ),
      );
    await this.projects.run(actor, async (c) => {
      for (const resource of Object.values(layout.resources)) {
        const asset = await this.layouts.rights.version(c, actor, resource.assetVersionId),
          license = (
            await c.query<{ id: string; terms: LicenseTerms }>(
              'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
              [actor.organizationId, projectId, asset.id],
            )
          ).rows[0];
        for (const code of rightsBlockers(license?.terms ?? null, {
          territory: market,
          channel: 'visual',
          ai: false,
          at: new Date().toISOString(),
        }))
          issues.push(
            releaseIssue(
              'RIGHTS_' + code,
              'asset.' + asset.id,
              'Действующая лицензия для рынка и канала',
              'Использование заблокировано',
              'Уточнить права и повторить preflight',
            ),
          );
        const upload = await this.layouts.rights.uploads.downloadable(actor, asset.upload_id),
          bytes = await this.layouts.rights.uploads.storage.get(upload.final_key!);
        if (digest(bytes) !== resource.hash) throw new IdentityError(409, 'RELEASE_RESOURCE_HASH');
        images[asset.id] = 'data:image/png;base64,' + bytes.toString('base64');
        if (license)
          licenses.push({ assetVersionId: asset.id, licenseId: license.id, hash: resource.hash });
      }
    });
    const manifest = {
      schemaVersion: 1,
      layoutId,
      layoutHash: layout.canonical_hash,
      profileId,
      profileHash: profile.canonical_hash,
      market,
      licenses,
      locale: layout.document.locale,
      sourceHashes: Object.fromEntries(
        Object.entries(layout.content).map(([id, c]) => [id, c.sourceHash]),
      ),
      fontHashes: (await localizationFontBundle()).fonts.map((f) => f.sha256),
      renderer: 'vega-layout-chrome-1',
      pipeline: 'vega-release-1',
    };
    return { layout, profile, issues, images, manifest };
  }
  check(actor: Actor, projectId: string, layoutId: string, profileId: string, market: string) {
    if (!market.trim() || market.length > 100)
      throw new IdentityError(422, 'RELEASE_MARKET_INVALID');
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        const snap = await this.snapshot(actor, projectId, layoutId, profileId, market),
          id = randomUUID(),
          hash = contentHash(canonicalJson(snap.manifest));
        if (!snap.issues.length) {
          const rendered = await this.renderer.render({
            document: snap.layout.document,
            content: snap.layout.content,
            images: snap.images,
          });
          for (const code of rendered.manifest.issues)
            snap.issues.push(
              releaseIssue(
                code.split(':')[0] ?? 'CONTENT_INVALID',
                'layout.' + (code.split(':')[1] ?? 'content'),
                'Текст и графика без ошибок вёрстки',
                code,
                'Исправить шрифты, фреймы или текст и повторить preflight',
              ),
            );
        }
        await c.query(
          'INSERT INTO release_preflights(id,organization_id,project_id,layout_id,profile_id,manifest,manifest_hash,issues,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            id,
            actor.organizationId,
            projectId,
            layoutId,
            profileId,
            JSON.stringify(snap.manifest),
            hash,
            JSON.stringify(snap.issues),
            actor.userId,
          ],
        );
        return { id, manifestHash: hash, issues: snap.issues, ready: !snap.issues.length };
      },
    );
  }
  async current(c: PoolClient, actor: Actor, projectId: string, id: string) {
    const row = (
      await c.query<CheckRow>(
        'SELECT * FROM release_preflights WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [actor.organizationId, projectId, id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'RELEASE_CHECK_NOT_FOUND');
    const snap = await this.snapshot(
      actor,
      projectId,
      row.layout_id,
      row.profile_id,
      row.manifest.market,
    );
    if (row.issues.length || snap.issues.length)
      throw new IdentityError(409, 'RELEASE_PREFLIGHT_BLOCKED');
    if (contentHash(canonicalJson(snap.manifest)) !== row.manifest_hash)
      throw new IdentityError(409, 'RELEASE_PREFLIGHT_STALE');
    for (const story of snap.layout.document.stories)
      for (const block of story.blocks)
        await this.projects.access.require(c, this.projects.principal(actor), 'works.export', {
          organizationId: actor.organizationId,
          projectId,
          workId: block.source.workId,
        });
    return { row, snap };
  }
  build(actor: Actor, projectId: string, checkId: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.export', true);
        const { row } = await this.current(c, actor, projectId, checkId),
          id = randomUUID();
        await c.query(
          "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'release.build',$5,$6)",
          [
            id,
            actor.organizationId,
            projectId,
            actor.userId,
            JSON.stringify({ items: [checkId] }),
            row.manifest_hash,
          ],
        );
        await c.query(
          'INSERT INTO release_builds(job_id,organization_id,project_id,preflight_id) VALUES($1,$2,$3,$4)',
          [id, actor.organizationId, projectId, checkId],
        );
        return { id, state: 'queued' };
      },
    );
  }
  private async packFiles(c: PoolClient, actor: Actor, projectId: string, ids: string[]) {
    const files: {
      name: string;
      bytes: Buffer;
      sha256: string;
      releaseId: string;
      manifest: unknown;
    }[] = [];
    let size = 0;
    for (const [index, id] of ids.entries()) {
      const release = (
        await c.query<{ candidate_id: string; manifest: unknown }>(
          `SELECT r.candidate_id,r.manifest FROM releases r
           WHERE r.organization_id=$1 AND r.project_id=$2 AND r.id=$3
             AND NOT EXISTS (SELECT 1 FROM release_revocations v WHERE v.release_id=r.id)`,
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!release) throw new IdentityError(409, 'RELEASE_PACK_INPUT_UNAVAILABLE');
      const { row } = await this.artifact(c, actor, projectId, release.candidate_id);
      size += row.bytes.length;
      if (size > 16 * 1024 * 1024) throw new IdentityError(422, 'RELEASE_PACK_SIZE_LIMIT');
      files.push({
        name: `document-${index + 1}.pdf`,
        bytes: row.bytes,
        sha256: row.artifact_hash,
        releaseId: id,
        manifest: release.manifest,
      });
    }
    return files;
  }
  buildPack(actor: Actor, projectId: string, ids: string[], requestId: string) {
    if (!ids.length || ids.length > 8 || new Set(ids).size !== ids.length)
      throw new IdentityError(422, 'RELEASE_PACK_INPUT_INVALID');
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.export', true);
        const input = { items: ids, mode: 'release-pack' as const, requestId };
        const hash = contentHash(canonicalJson(input));
        const prior = (
          await c.query<{ id: string; state: string; input_hash: string }>(
            `SELECT id,state,input_hash FROM jobs WHERE organization_id=$1 AND project_id=$2
             AND kind='release.build' AND input->>'mode'='release-pack' AND input->>'requestId'=$3`,
            [actor.organizationId, projectId, requestId],
          )
        ).rows[0];
        if (prior && prior.input_hash !== hash)
          throw new IdentityError(409, 'RELEASE_PACK_OPERATION_CONFLICT');
        await this.packFiles(c, actor, projectId, ids);
        if (prior) return { id: prior.id, state: prior.state };
        const id = randomUUID();
        await c.query(
          `INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash)
           VALUES($1,$2,$3,$4,'release.build',$5,$6)`,
          [id, actor.organizationId, projectId, actor.userId, JSON.stringify(input), hash],
        );
        await c.query(
          `INSERT INTO release_builds(job_id,organization_id,project_id,preflight_id)
           SELECT $1,r.organization_id,r.project_id,b.preflight_id
           FROM releases r JOIN release_builds b ON b.job_id=r.candidate_id
           WHERE r.organization_id=$2 AND r.project_id=$3 AND r.id=$4`,
          [id, actor.organizationId, projectId, ids[0]],
        );
        return { id, state: 'queued' };
      },
    );
  }
  packStatus(actor: Actor, projectId: string, id: string, download = false) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const job = await this.jobs.load(c, actor, id);
        if (
          job.project_id !== projectId ||
          job.kind !== 'release.build' ||
          job.input.mode !== 'release-pack'
        )
          throw new IdentityError(404, 'RELEASE_PACK_NOT_FOUND');
        if (!download) return { id, state: job.state, report: job.result, error: job.error_class };
        if (job.state !== 'completed') throw new IdentityError(409, 'RELEASE_PACK_NOT_READY');
        await this.packFiles(c, actor, projectId, job.input.items);
        const archive = (
          await c.query<{ bytes: Buffer; artifact_hash: string }>(
            'SELECT bytes,artifact_hash FROM release_artifacts WHERE organization_id=$1 AND project_id=$2 AND job_id=$3',
            [actor.organizationId, projectId, id],
          )
        ).rows[0];
        if (!archive || digest(archive.bytes) !== archive.artifact_hash)
          throw new IdentityError(409, 'RELEASE_PACK_HASH');
        return { name: 'vega-release.zip', bytes: archive.bytes.toString('base64') };
      },
    );
  }
  async execute(actor: Actor, lease: Lease) {
    const pack = await this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const job = await this.jobs.fenced(c, actor, lease);
        if (job.input.mode !== 'release-pack') return null;
        await this.projects.loadActive(c, actor, job.project_id, 'works.export', true);
        let files;
        let bytes;
        let result;
        try {
          files = await this.packFiles(c, actor, job.project_id, job.input.items);
          result = {
            files: files.map(({ name, sha256, releaseId, manifest }) => ({
              name,
              sha256,
              releaseId,
              manifest,
            })),
          };
          bytes = releaseArchive([
            ...files,
            { name: 'report.json', bytes: Buffer.from(JSON.stringify(result, null, 2)) },
          ]);
          if (bytes.length > 16 * 1024 * 1024)
            throw new IdentityError(422, 'RELEASE_PACK_SIZE_LIMIT');
        } catch (error) {
          if (!(error instanceof IdentityError) || ![409, 422].includes(error.status)) throw error;
          const failure = { code: error.code };
          await c.query(
            "UPDATE jobs SET state='failed',result=$2,error_class='schema',lease_until=NULL,version=version+1 WHERE id=$1",
            [lease.id, JSON.stringify(failure)],
          );
          return { ...failure, artifactHash: null };
        }
        const artifactHash = digest(bytes);
        await c.query(
          'INSERT INTO release_artifacts(job_id,organization_id,project_id,bytes,artifact_hash,proof) VALUES($1,$2,$3,$4,$5,$6)',
          [
            lease.id,
            actor.organizationId,
            job.project_id,
            bytes,
            artifactHash,
            JSON.stringify(result),
          ],
        );
        await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
        await c.query(
          "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify(result)],
        );
        return { ...result, artifactHash };
      },
    );
    if (pack) return pack;
    const initial = await this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.jobs.fenced(c, actor, lease);
        const b = (
          await c.query('SELECT * FROM release_builds WHERE job_id=$1 AND organization_id=$2', [
            lease.id,
            actor.organizationId,
          ])
        ).rows[0];
        if (!b) throw new IdentityError(404, 'RELEASE_BUILD_NOT_FOUND');
        await this.projects.loadActive(c, actor, b.project_id, 'works.export');
        return {
          ...(await this.current(c, actor, b.project_id, b.preflight_id)),
          projectId: b.project_id as string,
        };
      },
    );
    const rendered = await this.renderer.render({
      document: initial.snap.layout.document,
      content: initial.snap.layout.content,
      images: initial.snap.images,
    });
    if (!rendered.pdf) throw new IdentityError(409, 'RELEASE_LAYOUT_PREFLIGHT_BLOCKED');
    const built = await this.pipeline.build(rendered.pdf, initial.snap.profile.document);
    if (!built.ready) throw new IdentityError(409, 'RELEASE_PDF_PREFLIGHT_BLOCKED');
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.jobs.fenced(c, actor, lease);
        await this.projects.loadActive(c, actor, initial.projectId, 'works.export', true);
        await this.current(c, actor, initial.projectId, initial.row.id);
        const proof = {
          artifactHash: built.artifactHash,
          manifestHash: initial.row.manifest_hash,
          profileHash: built.profileHash,
          inspection: built.inspection,
          toolchain: rendered.manifest,
          printValidated: built.printValidated,
        };
        await c.query(
          'INSERT INTO release_artifacts(job_id,organization_id,project_id,bytes,artifact_hash,proof) VALUES($1,$2,$3,$4,$5,$6)',
          [
            lease.id,
            actor.organizationId,
            initial.projectId,
            built.bytes,
            built.artifactHash,
            JSON.stringify(proof),
          ],
        );
        await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
        await c.query(
          "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify({ artifactHash: built.artifactHash })],
        );
        return proof;
      },
    );
  }
  async artifact(c: PoolClient, actor: Actor, projectId: string, id: string) {
    const row = (
      await c.query(
        `SELECT a.*,b.preflight_id FROM release_artifacts a
          JOIN release_builds b ON b.job_id=a.job_id JOIN jobs j ON j.id=a.job_id
          WHERE a.organization_id=$1 AND a.project_id=$2 AND a.job_id=$3
            AND j.input->>'mode' IS DISTINCT FROM 'release-pack'`,
        [actor.organizationId, projectId, id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'RELEASE_ARTIFACT_NOT_FOUND');
    const checked = await this.current(c, actor, projectId, row.preflight_id);
    if (
      digest(row.bytes) !== row.artifact_hash ||
      row.proof.manifestHash !== checked.row.manifest_hash
    )
      throw new IdentityError(409, 'RELEASE_ARTIFACT_HASH');
    return { row, checked };
  }
  candidate(actor: Actor, projectId: string, id: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.load(c, actor, projectId, 'works.export');
        const { row } = await this.artifact(c, actor, projectId, id);
        return {
          id,
          artifactHash: row.artifact_hash,
          previewSourceHash: row.artifact_hash,
          bytes: row.bytes.toString('base64'),
          proof: row.proof,
        };
      },
    );
  }
  approve(
    actor: Actor,
    projectId: string,
    candidateId: string,
    market: string,
    operationId: string,
    expectedArtifactHash: string,
  ) {
    if (!market.trim() || market.length > 100 || !/^[0-9a-f-]{36}$/i.test(operationId))
      throw new IdentityError(422, 'RELEASE_INPUT_INVALID');
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        await this.projects.identity.requireRecentMfa(actor, c);
        await this.projects.loadActive(c, actor, projectId, 'works.export', true);
        const { row, checked } = await this.artifact(c, actor, projectId, candidateId);
        if (row.artifact_hash !== expectedArtifactHash)
          throw new IdentityError(412, 'RELEASE_PREVIEW_HASH_MISMATCH');
        for (const spread of checked.snap.layout.document.spreads) {
          const approved = (
            await c.query(
              'SELECT 1 FROM layout_spread_approvals WHERE organization_id=$1 AND project_id=$2 AND layout_revision_id=$3 AND spread_id=$4 AND canonical_hash=$5',
              [
                actor.organizationId,
                projectId,
                checked.row.layout_id,
                spread.id,
                checked.snap.layout.canonical_hash,
              ],
            )
          ).rowCount;
          if (!spread.locked || !approved)
            throw new IdentityError(409, 'RELEASE_LAYOUT_APPROVAL_REQUIRED');
        }
        const marketSnap = await this.snapshot(
          actor,
          projectId,
          checked.row.layout_id,
          checked.row.profile_id,
          market,
        );
        if (marketSnap.issues.length) throw new IdentityError(409, 'RELEASE_MARKET_RIGHTS_BLOCKED');
        const hash = contentHash(canonicalJson({ candidateId, market })),
          prior = (
            await c.query(
              'SELECT id,request_hash FROM releases WHERE organization_id=$1 AND project_id=$2 AND operation_id=$3',
              [actor.organizationId, projectId, operationId],
            )
          ).rows[0];
        if (prior) {
          if (prior.request_hash !== hash)
            throw new IdentityError(409, 'RELEASE_OPERATION_CONFLICT');
          return { id: prior.id as string };
        }
        const id = randomUUID();
        await c.query(
          'INSERT INTO releases(id,organization_id,project_id,candidate_id,operation_id,request_hash,market,manifest,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            id,
            actor.organizationId,
            projectId,
            candidateId,
            operationId,
            hash,
            market,
            JSON.stringify({
              ...checked.row.manifest,
              market,
              artifactHash: row.artifact_hash,
              proof: row.proof,
            }),
            actor.userId,
          ],
        );
        return { id };
      },
    );
  }
  revoke(actor: Actor, projectId: string, id: string, reason: string) {
    if (!reason.trim() || reason.length > 2000)
      throw new IdentityError(422, 'RELEASE_REVOKE_REASON');
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        await this.projects.identity.requireRecentMfa(actor, c);
        const r = (
          await c.query(
            'SELECT id FROM releases WHERE organization_id=$1 AND project_id=$2 AND id=$3',
            [actor.organizationId, projectId, id],
          )
        ).rows[0];
        if (!r) throw new IdentityError(404, 'RELEASE_NOT_FOUND');
        await c.query(
          'INSERT INTO release_revocations(release_id,organization_id,project_id,reason,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
          [id, actor.organizationId, projectId, reason, actor.userId],
        );
        return { id, revoked: true };
      },
    );
  }
  list(actor: Actor, projectId: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.load(c, actor, projectId, 'works.read');
        const rows = (
          await c.query(
            'SELECT r.*,v.reason AS revoke_reason FROM releases r LEFT JOIN release_revocations v ON v.release_id=r.id WHERE r.organization_id=$1 AND r.project_id=$2 ORDER BY r.created_at DESC LIMIT 100',
            [actor.organizationId, projectId],
          )
        ).rows;
        const items = [];
        for (const row of rows) {
          try {
            await this.artifact(c, actor, projectId, row.candidate_id);
            items.push(row);
          } catch (e) {
            if (e instanceof IdentityError && [403, 404, 409].includes(e.status)) continue;
            throw e;
          }
        }
        return { items };
      },
    );
  }
}
