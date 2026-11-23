import {
  canonicalJson,
  nativeFields,
  validateNativeRef,
  validateSnapshot,
  validateBook,
  validateBible,
  type NativeRef,
  type SnapshotNode,
} from '@vega/domain';
import type { PoolClient, WorkScope } from '@vega/persistence';
import { Works } from '../../works/service.js';
import { Collaboration } from '../../collaboration/service.js';
import { Books } from '../../books/service.js';
import { Director } from '../../director/service.js';
import { Narratives } from '../../narrative/service.js';
import { Education } from '../../education/service.js';
import { Comics } from '../../comics/service.js';
import { Layouts } from '../../layout/service.js';
import { Products } from '../../products/service.js';
import { Coloring } from '../../coloring/service.js';
import { VisualBibles } from '../../visual/bible.js';
import { Storyboards } from '../../storyboard/service.js';
import { MediaSources } from '../../media/sources.js';
import { MediaTimelines } from '../../media/timeline.js';
import type { Rights } from '../../rights/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';

const families = {
  layout: ['layout_versions', 'document_id'],
  comic: ['comic_documents', 'comic_id'],
  education: ['education_documents', 'document_id'],
  narrative: ['narrative_graphs', 'document_id'],
  product: ['product_documents', 'document_id'],
  coloring: ['coloring_documents', 'document_id'],
  bible: ['visual_bibles', 'bible_id'],
  storyboard: ['storyboard_documents', 'document_id'],
  timeline: ['media_timelines', 'document_id'],
} as const;
type FamilyKind = keyof typeof families;
export interface NativeSource {
  ref: NativeRef;
  familyKey: string;
  familyId: string;
  document: unknown;
  hash: string;
  headId: string;
  headHash: string;
  version: number;
  workState?: string;
  workVersion?: number;
}
export class NativeAdapters {
  constructor(
    readonly works: Works,
    readonly rights?: Rights,
  ) {}
  private rightsPort() {
    if (!this.rights) throw new IdentityError(503, 'NATIVE_ASSET_VALIDATOR_UNAVAILABLE');
    return this.rights;
  }
  scope(actor: Actor, projectId: string, ref: NativeRef): WorkScope {
    return {
      organizationId: actor.organizationId,
      projectId,
      workId: ref.workId!,
      branchId: ref.branchId!,
    };
  }
  async read(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    ref: NativeRef,
  ): Promise<NativeSource> {
    try {
      validateNativeRef(ref);
    } catch {
      throw new IdentityError(422, 'NATIVE_REFERENCE_INVALID');
    }
    await this.works.projects.load(c, actor, projectId, 'works.read');
    if (ref.kind === 'screenplay' || ref.kind === 'book') {
      const scope = this.scope(actor, projectId, ref);
      await this.works.authorize(c, actor, scope);
      // Creative Studio owns its task/serial context independently of editable root metadata.
      if (
        (
          await c.query(
            'SELECT 1 FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND artifact_refs @> $3::jsonb LIMIT 1',
            [actor.organizationId, projectId, JSON.stringify([{ workId: ref.workId }])],
          )
        ).rowCount
      )
        throw new IdentityError(409, 'NATIVE_USE_CREATIVE_REFINEMENT');
      const r = (
        await c.query<{
          head_revision_id: string;
          state: string;
          version: number;
          branch_id: string;
          canonical_hash: string;
        }>(
          'SELECT b.head_revision_id,w.state,w.version,r.branch_id,r.canonical_hash FROM work_branches b JOIN works w ON w.organization_id=b.organization_id AND w.project_id=b.project_id AND w.id=b.work_id JOIN work_revisions r ON r.organization_id=b.organization_id AND r.project_id=b.project_id AND r.work_id=b.work_id AND r.id=$5 WHERE b.organization_id=$1 AND b.project_id=$2 AND b.work_id=$3 AND b.id=$4',
          [actor.organizationId, projectId, ref.workId, ref.branchId, ref.id],
        )
      ).rows[0];
      if (!r || r.branch_id !== ref.branchId)
        throw new IdentityError(404, 'NATIVE_SOURCE_NOT_FOUND');
      const document = (await this.works.read(c, scope, ref.id)).nodes;
      await this.validate(c, actor, projectId, ref, document);
      const head = await this.works.read(c, scope, r.head_revision_id);
      return {
        ref,
        familyKey: `${ref.kind}:${ref.workId}:${ref.branchId}`,
        familyId: ref.workId!,
        document,
        hash: r.canonical_hash,
        headId: head.id,
        headHash: head.hash,
        version: 0,
        workState: r.state,
        workVersion: r.version,
      };
    }
    if (ref.kind === 'director') {
      const scope = this.scope(actor, projectId, ref);
      await this.works.authorize(c, actor, scope);
      const d = new Director(this.works);
      const old = await d.get(actor, scope, ref.id);
      const head = await d.get(actor, scope);
      await this.validate(c, actor, projectId, ref, old.document);
      return {
        ref,
        familyKey: `director:${ref.workId}:${ref.branchId}`,
        familyId: ref.workId!,
        document: old.document,
        hash: old.canonical_hash,
        headId: head.document_id,
        headHash: head.canonical_hash,
        version: head.version,
      };
    }
    if (ref.kind === 'teacher') {
      await this.works.projects.load(c, actor, projectId, 'works.approve');
      const row = await new Education(this.rightsPort()).getKey(actor, projectId, ref.id);
      const head = (
        await c.query<{ id: string; canonical_hash: string }>(
          'SELECT id,canonical_hash FROM education_keys WHERE organization_id=$1 AND project_id=$2 AND learner_revision_id=$3 ORDER BY created_at DESC,native_order DESC LIMIT 1',
          [actor.organizationId, projectId, row.document.learnerRevisionId],
        )
      ).rows[0]!;
      return {
        ref,
        familyKey: 'teacher:' + row.document.learnerRevisionId,
        familyId: row.document.learnerRevisionId,
        document: row.document,
        hash: row.hash,
        headId: head.id,
        headHash: head.canonical_hash,
        version: 0,
      };
    }
    const [table, column] = families[ref.kind as FamilyKind];
    // Identifiers are a closed server-side registry, never taken from client data.
    const row = (
      await c.query<{
        document: unknown;
        canonical_hash: string;
        family_id: string;
        version: number;
      }>(
        `SELECT document,canonical_hash,${column} AS family_id,version FROM ${table} WHERE organization_id=$1 AND project_id=$2 AND id=$3`,
        [actor.organizationId, projectId, ref.id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'NATIVE_SOURCE_NOT_FOUND');
    await this.validate(c, actor, projectId, ref, row.document);
    const head = (
      await c.query<{ id: string; canonical_hash: string; version: number }>(
        `SELECT id,canonical_hash,version FROM ${table} WHERE organization_id=$1 AND project_id=$2 AND ${column}=$3 ORDER BY version DESC LIMIT 1`,
        [actor.organizationId, projectId, row.family_id],
      )
    ).rows[0]!;
    return {
      ref,
      familyKey: `${ref.kind}:${row.family_id}`,
      familyId: row.family_id,
      document: row.document,
      hash: row.canonical_hash,
      headId: head.id,
      headHash: head.canonical_hash,
      version: head.version,
    };
  }
  async writable(c: PoolClient, actor: Actor, projectId: string, s: NativeSource) {
    await this.works.projects.loadActive(c, actor, projectId, 'works.write');
    if (s.ref.kind === 'teacher')
      await this.works.projects.load(c, actor, projectId, 'works.approve');
    if (s.ref.kind === 'timeline' || s.ref.kind === 'layout') {
      const table = s.ref.kind === 'layout' ? 'layout_locks' : 'media_locks';
      if (
        !(
          await c.query(
            `SELECT 1 FROM ${table} WHERE organization_id=$1 AND project_id=$2 AND document_id=$3 AND owner_id=$4 AND expires_at>clock_timestamp()`,
            [actor.organizationId, projectId, s.familyId, actor.userId],
          )
        ).rowCount
      )
        throw new IdentityError(423, 'NATIVE_LOCK_REQUIRED');
    }
    if (s.ref.id !== s.headId) throw new IdentityError(409, 'NATIVE_VERSION_CONFLICT');
    if (s.ref.kind === 'book' || s.ref.kind === 'screenplay') {
      const scope = this.scope(actor, projectId, s.ref);
      await this.works.authorize(c, actor, scope, true);
      const w = await this.works.lockWork(c, scope);
      if (!['working', 'editing'].includes(w.state))
        throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
      const working = (
        await c.query<{ id: string; nodes: unknown }>(
          'SELECT d.id,d.nodes FROM working_documents d WHERE d.organization_id=$1 AND d.project_id=$2 AND d.work_id=$3 AND d.branch_id=$4 FOR UPDATE',
          [actor.organizationId, projectId, s.ref.workId, s.ref.branchId],
        )
      ).rows[0];
      const sorted = (d: unknown) =>
        (d as SnapshotNode[]).slice().sort((a, b) => a.id.localeCompare(b.id));
      if (working && canonicalJson(sorted(working.nodes)) !== canonicalJson(sorted(s.document)))
        throw new IdentityError(409, 'NATIVE_SNAPSHOT_REQUIRED');
    }
  }
  async validate(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    ref: NativeRef,
    document: unknown,
  ) {
    try {
      if (ref.kind === 'book') {
        validateBook(document as SnapshotNode[]);
        return;
      }
      if (ref.kind === 'screenplay') {
        validateSnapshot(document as SnapshotNode[]);
        const root = (document as SnapshotNode[]).find((n) => n.kind === 'root');
        if (['book', 'creative_artifact'].includes(String(root?.data.type)))
          throw new IdentityError(422, 'NATIVE_KIND_MISMATCH');
        return;
      }
      if (ref.kind === 'director') {
        await new Director(this.works).validate(
          c,
          actor,
          this.scope(actor, projectId, ref),
          document as Parameters<Director['validate']>[3],
        );
        return;
      }
      if (ref.kind === 'narrative') {
        // get validates source existence; shape validation for patches is explicit below.
        const { validateGraphShape } = await import('@vega/domain');
        validateGraphShape(document as Parameters<Narratives['save']>[2]['document']);
        return;
      }
      const rights = this.rightsPort();
      switch (ref.kind) {
        case 'teacher':
          await this.works.projects.load(c, actor, projectId, 'works.approve');
          {
            const { validateTeacherKey } = await import('@vega/domain');
            validateTeacherKey(document as Parameters<Education['saveKey']>[2]);
          }
          break;
        case 'layout':
          await new Layouts(rights).inspect(
            actor,
            projectId,
            document as Parameters<Layouts['inspect']>[2],
          );
          break;
        case 'comic':
          await new Comics(new VisualBibles(rights)).validate(
            c,
            actor,
            projectId,
            document as Parameters<Comics['validate']>[3],
          );
          break;
        case 'education':
          await new Education(rights).validate(
            actor,
            projectId,
            document as Parameters<Education['validate']>[2],
          );
          break;
        case 'product':
          await new Products(rights).validate(
            actor,
            projectId,
            document as Parameters<Products['validate']>[2],
          );
          break;
        case 'coloring':
          await new Coloring(rights).validate(
            actor,
            projectId,
            document as Parameters<Coloring['validate']>[2],
          );
          break;
        case 'bible':
          validateBible(document as Parameters<VisualBibles['save']>[2]['document']);
          await new VisualBibles(rights).blockers(
            c,
            actor,
            projectId,
            document as Parameters<VisualBibles['blockers']>[3],
          );
          break;
        case 'storyboard':
          await new Storyboards(rights).inspect(
            actor,
            projectId,
            document as Parameters<Storyboards['inspect']>[2],
          );
          break;
        case 'timeline':
          await new MediaTimelines(new MediaSources(rights)).inspect(
            actor,
            projectId,
            document as Parameters<MediaTimelines['inspect']>[2],
          );
          break;
      }
    } catch (e) {
      if (e instanceof IdentityError) throw e;
      throw new IdentityError(422, e instanceof Error ? e.message : 'NATIVE_DOCUMENT_INVALID');
    }
  }
  async persist(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    source: NativeSource,
    document: unknown,
    lockToken?: string,
  ): Promise<NativeRef> {
    await this.writable(c, actor, projectId, source);
    await this.validate(c, actor, projectId, source.ref, document);
    const ref = source.ref;
    let id: string;
    if (ref.kind === 'book' || ref.kind === 'screenplay') {
      const scope = this.scope(actor, projectId, ref);
      const collaborative = (
        await c.query(
          'SELECT 1 FROM working_documents d JOIN collaboration_state s ON s.document_id=d.id WHERE d.organization_id=$1 AND d.project_id=$2 AND d.work_id=$3 AND d.branch_id=$4',
          [actor.organizationId, projectId, ref.workId, ref.branchId],
        )
      ).rowCount;
      if (collaborative)
        id = (
          await new Collaboration(this.works).applyNativeSnapshot(
            actor,
            scope,
            source.headId,
            source.document as SnapshotNode[],
            document as SnapshotNode[],
          )
        ).id;
      else if (ref.kind === 'book')
        id = (
          await new Books(this.works).save(actor, scope, source.headId, document as SnapshotNode[])
        ).id;
      else {
        id = (await this.works.save(actor, scope, source.headId, document as SnapshotNode[])).id;
        await c.query(
          'UPDATE working_documents SET nodes=$5,version=version+1 WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
          [actor.organizationId, projectId, ref.workId, ref.branchId, JSON.stringify(document)],
        );
      }
    } else if (ref.kind === 'director')
      id = (
        await new Director(this.works).save(
          actor,
          this.scope(actor, projectId, ref),
          document as Parameters<Director['save']>[2],
          source.version,
        )
      ).id;
    else if (ref.kind === 'narrative')
      id = (
        await new Narratives(this.works.projects).save(actor, projectId, {
          document: document as Parameters<Narratives['save']>[2]['document'],
          documentId: source.familyId,
          expectedVersion: source.version,
        })
      ).id;
    else {
      const rights = this.rightsPort();
      const common = { documentId: source.familyId, expectedVersion: source.version };
      switch (ref.kind) {
        case 'teacher':
          id = (
            await new Education(rights).saveKey(
              actor,
              projectId,
              document as Parameters<Education['saveKey']>[2],
            )
          ).id;
          break;
        case 'layout':
          id = (
            await new Layouts(rights).save(actor, projectId, {
              ...common,
              ...(lockToken ? { lockToken } : {}),
              document: document as Parameters<Layouts['save']>[2]['document'],
            })
          ).id;
          break;
        case 'comic':
          id = (
            await new Comics(new VisualBibles(rights)).save(actor, projectId, {
              comicId: source.familyId,
              expectedVersion: source.version,
              document: document as Parameters<Comics['save']>[2]['document'],
            })
          ).id;
          break;
        case 'education':
          id = (
            await new Education(rights).save(actor, projectId, {
              ...common,
              document: document as Parameters<Education['save']>[2]['document'],
            })
          ).id;
          break;
        case 'product':
          id = (
            await new Products(rights).save(actor, projectId, {
              ...common,
              document: document as Parameters<Products['save']>[2]['document'],
            })
          ).id;
          break;
        case 'coloring':
          id = (
            await new Coloring(rights).save(actor, projectId, {
              ...common,
              document: document as Parameters<Coloring['save']>[2]['document'],
            })
          ).id;
          break;
        case 'bible':
          id = (
            await new VisualBibles(rights).save(actor, projectId, {
              bibleId: source.familyId,
              expectedVersion: source.version,
              document: document as Parameters<VisualBibles['save']>[2]['document'],
            })
          ).id;
          break;
        case 'storyboard':
          id = (
            await new Storyboards(rights).save(actor, projectId, {
              ...common,
              document: document as Parameters<Storyboards['save']>[2]['document'],
            })
          ).id;
          break;
        case 'timeline':
          id = (
            await new MediaTimelines(new MediaSources(rights)).save(actor, projectId, {
              ...common,
              ...(lockToken ? { lockToken } : {}),
              document: document as Parameters<MediaTimelines['save']>[2]['document'],
            })
          ).id;
          break;
      }
    }
    return { ...ref, id };
  }
  async versions(c: PoolClient, actor: Actor, projectId: string, s: NativeSource) {
    let ids: { id: string }[];
    if (['book', 'screenplay'].includes(s.ref.kind))
      ids = (
        await c.query<{ id: string }>(
          'SELECT id FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 ORDER BY created_at DESC,id LIMIT 100',
          [actor.organizationId, projectId, s.ref.workId, s.ref.branchId],
        )
      ).rows;
    else if (s.ref.kind === 'director')
      ids = (
        await c.query<{ id: string }>(
          'SELECT id FROM director_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 ORDER BY created_at DESC,id LIMIT 100',
          [actor.organizationId, projectId, s.ref.workId, s.ref.branchId],
        )
      ).rows;
    else if (s.ref.kind === 'teacher')
      ids = (
        await c.query<{ id: string }>(
          'SELECT id FROM education_keys WHERE organization_id=$1 AND project_id=$2 AND learner_revision_id=$3 ORDER BY created_at DESC,native_order DESC LIMIT 100',
          [actor.organizationId, projectId, s.familyId],
        )
      ).rows;
    else {
      const [table, column] = families[s.ref.kind as FamilyKind];
      ids = (
        await c.query<{ id: string }>(
          `SELECT id FROM ${table} WHERE organization_id=$1 AND project_id=$2 AND ${column}=$3 ORDER BY version DESC LIMIT 100`,
          [actor.organizationId, projectId, s.familyId],
        )
      ).rows;
    }
    return ids.map((r) => ({ ...s.ref, id: r.id }));
  }
  fields(s: NativeSource) {
    return nativeFields(s.ref.kind, s.document);
  }
}
