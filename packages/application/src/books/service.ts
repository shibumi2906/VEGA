import { randomUUID } from 'node:crypto';
import { validateBook, chapterHash, type BookStyle, type SnapshotNode } from '@vega/domain';
import type { WorkScope } from '@vega/persistence';
import { Works } from '../works/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class Books {
  constructor(readonly works: Works) {}
  create(actor: Actor, projectId: string, title: string, style: BookStyle) {
    if (!title?.trim() || title.length > 200) throw new IdentityError(422, 'BOOK_TITLE_INVALID');
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
      const scope = await this.works.repository.create(c, actor.organizationId, projectId, title);
      const root = randomUUID(),
        volume = randomUUID(),
        part = randomUUID(),
        chapter = randomUUID();
      const nodes: SnapshotNode[] = [
        {
          id: root,
          parentId: null,
          kind: 'root',
          position: 0,
          data: { type: 'book', title, style },
        },
        {
          id: randomUUID(),
          parentId: root,
          kind: 'beat',
          position: 0,
          data: { type: 'outline' },
          text: 'Outline',
        },
        {
          id: randomUUID(),
          parentId: root,
          kind: 'beat',
          position: 1,
          data: { type: 'front_matter' },
          text: title,
        },
        {
          id: volume,
          parentId: root,
          kind: 'beat',
          position: 2,
          data: { type: 'volume', title: 'Volume 1' },
        },
        {
          id: part,
          parentId: volume,
          kind: 'beat',
          position: 0,
          data: { type: 'part', title: 'Part 1' },
        },
        {
          id: chapter,
          parentId: part,
          kind: 'scene',
          position: 0,
          data: { type: 'chapter', title: 'Chapter 1' },
        },
        {
          id: randomUUID(),
          parentId: chapter,
          kind: 'beat',
          position: 0,
          data: { type: 'paragraph' },
          text: '',
        },
        {
          id: randomUUID(),
          parentId: root,
          kind: 'beat',
          position: 3,
          data: { type: 'back_matter' },
          text: '',
        },
      ];
      validateBook(nodes);
      const revision = await this.works.repository.snapshot(c, scope, null, nodes);
      return { scope, revision, nodes };
    });
  }
  async get(actor: Actor, scope: WorkScope, revisionId?: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope);
      const head = (
        await c.query('SELECT head_revision_id FROM work_branches WHERE id=$1', [scope.branchId])
      ).rows[0].head_revision_id;
      const exact = revisionId ?? head;
      if (
        !(
          await c.query(
            'SELECT 1 FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5',
            [actor.organizationId, scope.projectId, scope.workId, scope.branchId, exact],
          )
        ).rowCount
      )
        throw new IdentityError(404, 'BOOK_REVISION_NOT_FOUND');
      const revision = await this.works.read(c, scope, exact);
      validateBook(revision.nodes);
      const approvals = (
        await c.query(
          'SELECT chapter_id,chapter_hash,revision_id,actor_id FROM book_chapter_approvals WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND revision_id=$5',
          [actor.organizationId, scope.projectId, scope.workId, scope.branchId, revision.id],
        )
      ).rows;
      const canEdit = await this.works.projects.access.check(
        this.works.projects.principal(actor),
        'works.write',
        scope,
      );
      return { ...revision, approvals, canEdit };
    });
  }
  save(actor: Actor, scope: WorkScope, expectedHead: string, nodes: SnapshotNode[]) {
    validateBook(nodes);
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.authorize(c, actor, scope, true);
        await this.works.lockWork(c, scope);
        const doc = (
          await c.query(
            'SELECT id FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 FOR UPDATE',
            [actor.organizationId, scope.projectId, scope.workId, scope.branchId],
          )
        ).rows[0];
        if (
          doc &&
          (await c.query('SELECT 1 FROM collaboration_state WHERE document_id=$1', [doc.id]))
            .rowCount
        )
          throw new IdentityError(409, 'USE_COLLABORATIVE_COMMAND');
        const revision = await this.works.save(actor, scope, expectedHead, nodes);
        if (doc)
          await c.query('UPDATE working_documents SET nodes=$2,version=version+1 WHERE id=$1', [
            doc.id,
            JSON.stringify(nodes),
          ]);
        return revision;
      },
    );
  }
  approveChapter(
    actor: Actor,
    scope: WorkScope,
    input: { revisionId: string; chapterId: string; hash: string; reason: string },
  ) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.requireApprover(c, actor, scope.projectId);
      await this.works.authorize(c, actor, scope);
      await this.works.projects.access.require(
        c,
        this.works.projects.principal(actor),
        'works.approve',
        scope,
      );
      if (!input.reason?.trim() || input.reason.length > 1000)
        throw new IdentityError(422, 'REASON_REQUIRED');
      const head = (
        await c.query('SELECT head_revision_id FROM work_branches WHERE id=$1 FOR UPDATE', [
          scope.branchId,
        ])
      ).rows[0].head_revision_id;
      if (head !== input.revisionId) throw new IdentityError(412, 'BOOK_REVISION_STALE');
      const revision = await this.works.read(c, scope, input.revisionId);
      validateBook(revision.nodes);
      if (chapterHash(revision.nodes, input.chapterId) !== input.hash)
        throw new IdentityError(412, 'BOOK_CHAPTER_HASH_CONFLICT');
      await c.query(
        'INSERT INTO book_chapter_approvals(id,organization_id,project_id,work_id,branch_id,revision_id,chapter_id,chapter_hash,actor_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(organization_id,project_id,work_id,branch_id,revision_id,chapter_id) DO NOTHING',
        [
          randomUUID(),
          actor.organizationId,
          scope.projectId,
          scope.workId,
          scope.branchId,
          input.revisionId,
          input.chapterId,
          input.hash,
          actor.userId,
          input.reason,
        ],
      );
      return {
        revisionId: input.revisionId,
        chapterId: input.chapterId,
        hash: input.hash,
        approved: true,
      };
    });
  }
}
