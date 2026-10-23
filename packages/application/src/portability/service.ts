import { createPublicKey, randomUUID, type KeyObject } from 'node:crypto';
import { canonicalJson, rightsBlockers, type LicenseTerms } from '@vega/domain';
import { IdentityError, type Actor } from '../identity/service.js';
import { Layouts } from '../layout/service.js';
import { digest } from '../assets/service.js';
import { DockerScanner } from '../assets/scanner.js';
import {
  PortableArchive,
  AgeEncryption,
  packageSections,
  type PackageManifest,
} from './archive.js';
// Only domain content is selected. Credentials, sessions, AI/provider configuration, grants and external delivery state have no serialization path.
export const portableTables = {
  canon: [
    'project_seeds',
    'assumptions',
    'assumption_versions',
    'canon_branches',
    'canon_entities',
    'canon_entity_versions',
    'canon_facts',
    'canon_fact_versions',
    'canon_fact_sources',
    'canon_events',
    'canon_event_versions',
    'canon_knowledge',
    'canon_snapshots',
    'canon_approvals',
  ],
  works: [
    'works',
    'working_documents',
    'director_documents',
    'director_heads',
    'comment_threads',
    'comment_replies',
    'comment_attachments',
    'work_branches',
    'work_nodes',
    'project_structure_nodes',
    'visual_bibles',
    'image_edits',
    'comic_documents',
    'coloring_documents',
    'product_documents',
    'education_documents',
    'education_keys',
    'storyboard_documents',
    'media_sources',
    'media_timelines',
    'narrative_graphs',
    'narrative_nodes',
    'narrative_edges',
    'layout_versions',
  ],
  revisions: [
    'work_revisions',
    'node_versions',
    'text_versions',
    'revision_parents',
    'work_decisions',
    'book_chapter_approvals',
    'layout_spread_approvals',
    'localization_approvals',
    'narrative_approvals',
    'visual_bible_approvals',
    'comic_image_approvals',
  ],
  dependencies: ['adaptation_mappings', 'usage_links'],
  profiles: [
    'adaptation_profiles',
    'screenplay_production',
    'production_profile_versions',
    'media_profiles',
    'localization_sources',
    'localization_targets',
    'localization_glossaries',
  ],
  rights: ['license_versions', 'rights_similarity_findings', 'rights_similarity_reviews'],
  assets: ['asset_uploads', 'assets', 'asset_versions'],
} as const;
const allTables = Object.values(portableTables).flat() as readonly string[],
  uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const archiveOnly = new Set([
  'canon_approvals',
  'work_decisions',
  'book_chapter_approvals',
  'layout_spread_approvals',
  'localization_approvals',
  'narrative_approvals',
  'visual_bible_approvals',
  'comic_image_approvals',
]);
function transport(value: unknown): unknown {
  if (Buffer.isBuffer(value)) return { $bytes: value.toString('base64') };
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(transport);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, transport(v)]));
  return value;
}
export class Portability {
  readonly archive = new PortableArchive();
  constructor(
    readonly layouts: Layouts,
    readonly signingKey: KeyObject,
    readonly encryption = new AgeEncryption(),
  ) {}
  get projects() {
    return this.layouts.projects;
  }
  async pack(actor: Actor, projectId: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const project = await this.projects.loadActive(c, actor, projectId, 'works.export', true),
          branches = (
            await c.query(
              'SELECT work_id,id FROM work_branches WHERE organization_id=$1 AND project_id=$2',
              [actor.organizationId, projectId],
            )
          ).rows;
        for (const b of branches) {
          const scope = {
            organizationId: actor.organizationId,
            projectId,
            workId: b.work_id,
            branchId: b.id,
          };
          await this.layouts.works.authorize(c, actor, scope);
          await this.projects.access.require(
            c,
            this.projects.principal(actor),
            'works.export',
            scope,
          );
        }
        const files: Record<string, Buffer> = {},
          sections = {} as PackageManifest['sections'],
          exclusions: PackageManifest['exclusions'] = [
            {
              scope: 'credentials/provider/secrets/grants/sessions',
              reason: 'Учётные данные, настройки провайдеров и права доступа не переносятся',
            },
            {
              scope: 'approvals/jobs/external-publications',
              reason:
                'Операционные разрешения, утверждения и внешние публикации не активируются в новом проекте',
            },
          ];
        const transferableIds = new Set<string>();
        const assets = (
          await c.query(
            'SELECT v.id,v.upload_id FROM asset_versions v WHERE v.organization_id=$1 AND v.project_id=$2',
            [actor.organizationId, projectId],
          )
        ).rows;
        for (const asset of assets) {
          const license = (
              await c.query<{ terms: LicenseTerms }>(
                'SELECT terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
                [actor.organizationId, projectId, asset.id],
              )
            ).rows[0],
            allowed =
              license?.terms.basis === 'owned' &&
              !rightsBlockers(license.terms, {
                territory: '*',
                channel: 'portability',
                ai: false,
                at: new Date().toISOString(),
              }).length;
          if (!allowed) {
            exclusions.push({
              scope: 'asset.' + asset.id,
              reason: 'Нет подтверждённого права на перенос bytes; метаданные и права сохранены',
            });
            continue;
          }
          transferableIds.add(asset.id);
          const upload = await this.layouts.rights.uploads.downloadable(actor, asset.upload_id),
            bytes = await this.layouts.rights.uploads.storage.get(upload.final_key!);
          if (digest(bytes) !== upload.expected_hash)
            throw new IdentityError(409, 'PACKAGE_ASSET_HASH');
          files['assets/' + upload.expected_hash + '.bin'] = bytes;
        }
        const importedRecord = (
          await c.query(
            'SELECT archive,source_public_key FROM portable_project_imports WHERE organization_id=$1 AND project_id=$2',
            [actor.organizationId, projectId],
          )
        ).rows[0];
        const priorArchive = importedRecord?.source_public_key
          ? await this.archive.inspect(
              importedRecord.archive,
              createPublicKey(importedRecord.source_public_key),
            )
          : null;
        for (const section of packageSections) {
          sections[section] = { count: 0, paths: [] };
          for (const table of portableTables[section]) {
            if (table === 'education_keys')
              try {
                await this.projects.load(c, actor, projectId, 'works.approve');
              } catch (e) {
                if (e instanceof IdentityError && e.status === 403) {
                  exclusions.push({
                    scope: table,
                    reason: 'Нет права доступа к ключам преподавателя',
                  });
                  continue;
                }
                throw e;
              }
            const rows = (
              await c.query(
                table === 'comment_replies'
                  ? 'SELECT r.* FROM comment_replies r JOIN comment_threads t ON t.organization_id=r.organization_id AND t.id=r.thread_id WHERE r.organization_id=$1 AND t.project_id=$2 ORDER BY r.id'
                  : `SELECT * FROM ${table} WHERE organization_id=$1 AND project_id=$2 ORDER BY 1,2`,
                [actor.organizationId, projectId],
              )
            ).rows;
            const historical = priorArchive?.files['data/' + table + '.json'];
            if (historical && archiveOnly.has(table))
              rows.push(
                ...JSON.parse(historical.toString('utf8')).map((r: Record<string, unknown>) => ({
                  ...r,
                  historical: true,
                  legacyProjectId: priorArchive!.manifest.project.id,
                })),
              );
            if (rows.length > 10000) throw new IdentityError(422, 'PACKAGE_RECORD_LIMIT');
            if (table === 'media_sources')
              for (const row of rows) {
                if (transferableIds.has(row.original_version_id)) continue;
                delete row.proxy;
                delete row.proxy_hash;
                exclusions.push({
                  scope: 'media-proxy.' + String(row.id),
                  reason:
                    'Производный proxy не переносится; сохраняются метаданные и разрешённый master для повторной сборки',
                });
              }
            if (table === 'asset_uploads')
              for (const row of rows) {
                delete row.object_key;
                delete row.final_key;
              }
            const path = 'data/' + table + '.json';
            files[path] = Buffer.from(canonicalJson(transport(rows)));
            sections[section].paths.push(path);
            sections[section].count += rows.length;
          }
        }
        const manifest: PackageManifest = {
          schemaVersion: 'vega-portability-2',
          project: {
            id: projectId,
            name: project.name,
            rightsHolder: { kind: project.rights_holder_kind, name: project.rights_holder_name },
          },
          sections,
          files: Object.entries(files)
            .map(([path, b]) => ({ path, size: b.length, sha256: digest(b) }))
            .sort((a, b) => a.path.localeCompare(b.path)),
          exclusions,
        };
        const bytes = await this.archive.build(manifest, files, this.signingKey);
        await this.projects.loadActive(c, actor, projectId, 'works.export', true);
        return { bytes, manifest };
      },
      'repeatable read',
    );
  }
  async export(actor: Actor, projectId: string, recipient: string) {
    const out = await this.pack(actor, projectId),
      bytes = await this.encryption.encrypt(out.bytes, recipient);
    await this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.export', true);
        const branches = (
          await c.query(
            'SELECT work_id,id FROM work_branches WHERE organization_id=$1 AND project_id=$2',
            [actor.organizationId, projectId],
          )
        ).rows;
        for (const b of branches) {
          const scope = {
            organizationId: actor.organizationId,
            projectId,
            workId: b.work_id,
            branchId: b.id,
          };
          await this.layouts.works.authorize(c, actor, scope);
          await this.projects.access.require(
            c,
            this.projects.principal(actor),
            'works.export',
            scope,
          );
        }
        for (const entry of out.manifest.files.filter((f) => f.path.startsWith('assets/'))) {
          const versions = (
            await c.query<{ terms: LicenseTerms | null }>(
              `SELECT (SELECT terms FROM license_versions l WHERE l.organization_id=v.organization_id AND l.asset_version_id=v.id ORDER BY version DESC LIMIT 1) AS terms FROM asset_versions v JOIN asset_uploads u ON u.id=v.upload_id AND u.organization_id=v.organization_id WHERE v.organization_id=$1 AND v.project_id=$2 AND u.expected_hash=$3 AND u.state='clean'`,
              [actor.organizationId, projectId, entry.sha256],
            )
          ).rows;
          if (
            !versions.some(
              (v) =>
                v.terms?.basis === 'owned' &&
                !rightsBlockers(v.terms, {
                  territory: '*',
                  channel: 'portability',
                  ai: false,
                  at: new Date().toISOString(),
                }).length,
            )
          )
            throw new IdentityError(409, 'PACKAGE_RIGHTS_CHANGED');
        }
      },
    );
    return {
      bytes: bytes.toString('base64'),
      hash: digest(bytes),
      manifest: out.manifest,
      encryption: 'age',
    };
  }
  async dryRun(bytes: Buffer, publicKey: KeyObject) {
    const out = await this.archive.inspect(bytes, publicKey);
    for (const path of Object.keys(out.files))
      if (path.startsWith('data/') && !allTables.includes(path.slice(5, -5)))
        throw new IdentityError(422, 'PACKAGE_TABLE_UNSUPPORTED');
    return {
      manifest: out.manifest,
      archiveHash: digest(bytes),
      primaryDataChanged: false,
      aiCalls: 0,
    };
  }
  async import(actor: Actor, bytes: Buffer, publicKey: KeyObject, operationId: string) {
    if (!uuid.test(operationId)) throw new IdentityError(422, 'PACKAGE_OPERATION_INVALID');
    const checked = await this.archive.inspect(bytes, publicKey),
      archiveHash = digest(bytes);
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.identity.requireAdministrator(actor, c);
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,140))', [
          actor.organizationId + operationId,
        ]);
        const prior = (
          await c.query(
            'SELECT project_id,archive_hash,id_map FROM portable_project_imports WHERE organization_id=$1 AND operation_id=$2',
            [actor.organizationId, operationId],
          )
        ).rows[0];
        if (prior) {
          await this.projects.load(c, actor, prior.project_id, 'projects.read');
          if (prior.archive_hash !== archiveHash)
            throw new IdentityError(409, 'PACKAGE_OPERATION_CONFLICT');
          return { projectId: prior.project_id as string, idMap: prior.id_map, duplicate: true };
        }
        const project = await this.projects.create(actor, {
            name: checked.manifest.project.name,
            rightsHolder: checked.manifest.project.rightsHolder,
            approverUserId: actor.userId,
          }),
          mapping = new Map<string, string>([[checked.manifest.project.id, project.id]]),
          hashes = new Map<string, string>();
        const remap = (v: unknown): unknown => {
          if (typeof v === 'string') {
            if (uuid.test(v)) {
              if (!mapping.has(v)) mapping.set(v, randomUUID());
              return mapping.get(v)!;
            }
            return hashes.get(v) ?? v;
          }
          if (Array.isArray(v)) return v.map(remap);
          if (v && typeof v === 'object')
            return Object.fromEntries(
              Object.entries(v).map(([k, value]) => [
                uuid.test(k) ? String(remap(k)) : k,
                remap(value),
              ]),
            );
          return v;
        };
        const pending: {
            table: string;
            original: Record<string, unknown>;
            row: Record<string, unknown>;
          }[] = [],
          heads: { id: string; head: string }[] = [],
          archivalTables: string[] = [];
        for (const [path, buffer] of Object.entries(checked.files))
          if (path.startsWith('data/')) {
            const table = path.slice(5, -5);
            if (!allTables.includes(table))
              throw new IdentityError(422, 'PACKAGE_TABLE_UNSUPPORTED');
            const rows = JSON.parse(buffer.toString('utf8')) as Record<string, unknown>[];
            if (!Array.isArray(rows) || rows.length > 10000)
              throw new IdentityError(422, 'PACKAGE_ROWS_INVALID');
            if (archiveOnly.has(table)) {
              if (rows.length) archivalTables.push(table);
              continue;
            }
            for (const original of rows) {
              if (table === 'media_sources' && !original.proxy) {
                archivalTables.push(table);
                continue;
              }
              mapping.set(String(original.organization_id), actor.organizationId);
              for (const k of ['actor_id', 'created_by', 'author_id', 'owner_id', 'approved_by'])
                if (typeof original[k] === 'string') mapping.set(String(original[k]), actor.userId);
              const row = remap(original) as Record<string, unknown>;
              row.organization_id = actor.organizationId;
              row.project_id = project.id;
              for (const key of ['actor_id', 'created_by', 'author_id', 'owner_id', 'approved_by'])
                if (key in row) row[key] = actor.userId;
              if (table === 'director_heads') {
                row.state = 'working';
                row.approved_id = null;
              }
              if (table === 'comment_threads') {
                row.status = 'resolved';
                if (row.suggestion_state === 'pending') row.suggestion_state = 'rejected';
              }
              if (table === 'works') {
                row.state = 'working';
                row.approved_revision_id = null;
                row.approved_hash = null;
              }
              if (table === 'work_branches' && typeof row.head_revision_id === 'string') {
                heads.push({ id: String(row.id), head: row.head_revision_id });
                row.head_revision_id = null;
              }
              if (table === 'asset_uploads') {
                const blob = checked.files['assets/' + String(original.expected_hash) + '.bin'],
                  key = 'portable/' + project.id + '/' + String(row.id);
                row.object_key = key + '/staging';
                row.final_key = null;
                row.state = 'rejected';
                if (blob) {
                  if (
                    digest(blob) !== original.expected_hash ||
                    (await new DockerScanner().inspect(blob, String(original.mime))) !== 'clean'
                  )
                    throw new IdentityError(422, 'PACKAGE_ASSET_SCAN_FAILED');
                  await this.layouts.rights.uploads.storage.put(key, blob);
                  row.final_key = key;
                  row.state = 'clean';
                }
              }
              pending.push({ table, original, row });
            }
          }
        if (pending.length > 30000) throw new IdentityError(422, 'PACKAGE_RECORD_LIMIT');
        // Recompute canonical bytes and propagate content hashes after UUID remap.
        for (let iteration = 0; iteration < 16; iteration++) {
          let changed = false;
          for (const item of pending) {
            const old = item.original.canonical_bytes as { $bytes?: string } | undefined;
            if (!old?.$bytes) {
              if (typeof item.original.canonical_hash === 'string') {
                const key = Object.keys(item.original).find(
                  (k) =>
                    k !== 'canonical_hash' &&
                    digest(Buffer.from(canonicalJson(item.original[k]))) ===
                      item.original.canonical_hash,
                );
                if (key) {
                  item.row[key] = remap(item.original[key]);
                  const h = digest(Buffer.from(canonicalJson(item.row[key])));
                  item.row.canonical_hash = h;
                  if (hashes.get(item.original.canonical_hash) !== h) {
                    hashes.set(item.original.canonical_hash, h);
                    changed = true;
                  }
                }
              }
              continue;
            }
            const raw = Buffer.from(old.$bytes, 'base64').toString('utf8'),
              field = Object.keys(item.original).find(
                (k) =>
                  k !== 'canonical_bytes' &&
                  (canonicalJson(item.original[k]) === raw || item.original[k] === raw),
              );
            if (!field) throw new IdentityError(422, 'PACKAGE_CANONICAL_FIELD');
            const plainText =
                typeof item.original[field] === 'string' && item.original[field] === raw,
              updated = plainText ? item.original[field] : remap(item.original[field]);
            item.row[field] = updated;
            const canonical = Buffer.from(plainText ? String(updated) : canonicalJson(updated));
            item.row.canonical_bytes = { $bytes: canonical.toString('base64') };
            const oldHash = digest(Buffer.from(old.$bytes, 'base64')),
              newHash = digest(canonical);
            if (hashes.get(oldHash) !== newHash) {
              hashes.set(oldHash, newHash);
              changed = true;
            }
          }
          if (!changed) break;
          if (iteration === 15) throw new IdentityError(422, 'PACKAGE_HASH_GRAPH_CYCLE');
        }
        const schema = (
          await c.query<{
            table_name: string;
            column_name: string;
            data_type: string;
            is_generated: string;
          }>(
            "SELECT table_name,column_name,data_type,is_generated FROM information_schema.columns WHERE table_schema='public'",
          )
        ).rows;
        for (const item of pending)
          for (const col of schema.filter((s) => s.table_name === item.table)) {
            if (col.data_type === 'jsonb' && Object.hasOwn(item.original, col.column_name))
              item.row[col.column_name] = remap(item.original[col.column_name]);
            else if (
              typeof item.row[col.column_name] === 'string' &&
              hashes.has(item.row[col.column_name] as string)
            )
              item.row[col.column_name] = hashes.get(item.row[col.column_name] as string);
          }
        // FK ordering is resolved with savepoints, never by disabling constraints/triggers/RLS.
        while (pending.length) {
          let progress = false;
          for (let index = 0; index < pending.length;) {
            const item = pending[index]!,
              columns = schema.filter(
                (s) =>
                  s.table_name === item.table &&
                  s.is_generated === 'NEVER' &&
                  s.column_name !== 'created_txid' &&
                  Object.hasOwn(item.row, s.column_name),
              );
            const values = columns.map((s) => {
              let v = item.row[s.column_name];
              if (v && typeof v === 'object' && '$bytes' in v)
                v = Buffer.from(String((v as { $bytes: string }).$bytes), 'base64');
              else if (s.data_type === 'jsonb') v = canonicalJson(v);
              return v;
            });
            await c.query('SAVEPOINT portable_row');
            try {
              await c.query(
                'INSERT INTO ' +
                  item.table +
                  '(' +
                  columns.map((s) => '"' + s.column_name + '"').join(',') +
                  ') VALUES(' +
                  values.map((_, i) => '$' + (i + 1)).join(',') +
                  ')',
                values,
              );
              await c.query('RELEASE SAVEPOINT portable_row');
              pending.splice(index, 1);
              progress = true;
            } catch (e) {
              await c.query('ROLLBACK TO SAVEPOINT portable_row');
              await c.query('RELEASE SAVEPOINT portable_row');
              if (
                typeof e === 'object' &&
                e !== null &&
                'code' in e &&
                (e.code === '23503' ||
                  (e.code === '23514' &&
                    e instanceof Error &&
                    /Snapshot is frozen|Shot requires same-revision scene/.test(e.message)))
              ) {
                index++;
                continue;
              }
              throw e;
            }
          }
          if (!progress) throw new IdentityError(422, 'PACKAGE_UNRESOLVED_REFERENCES');
        }
        for (const h of heads)
          await c.query(
            'UPDATE work_branches SET head_revision_id=$2 WHERE organization_id=$1 AND project_id=$3 AND id=$4',
            [actor.organizationId, h.head, project.id, h.id],
          );
        await c.query(
          'INSERT INTO portable_project_imports(organization_id,operation_id,project_id,archive_hash,manifest,id_map,archive,created_by,source_public_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            actor.organizationId,
            operationId,
            project.id,
            archiveHash,
            canonicalJson(checked.manifest),
            canonicalJson(Object.fromEntries(mapping)),
            bytes,
            actor.userId,
            publicKey.export({ type: 'spki', format: 'pem' }).toString(),
          ],
        );
        return {
          projectId: project.id,
          idMap: Object.fromEntries(mapping),
          duplicate: false,
          archivalTables,
          approvalsActivated: false,
          grantsFromArchive: 0,
        };
      },
    );
  }
}
