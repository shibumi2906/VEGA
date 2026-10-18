import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { restoreText, type WorkScope, type PoolClient } from '@vega/persistence';
import type { SnapshotNode } from '@vega/domain';
import { IdentityError, type Actor } from '../identity/service.js';
import { Collaboration } from './service.js';
import { Notifications } from '../operations/tasks/notifications.js';
interface Thread {
  id: string;
  document_id: string;
  epoch: string;
  revision_id: string;
  node_id: string;
  start_anchor: string;
  end_anchor: string;
  fallback: string;
  suggestion: string | null;
  suggestion_state: string;
  status: string;
  version: number;
}
export interface ReplyInput {
  body: string;
  mentions?: string[];
  attachments?: string[];
}
export class Comments {
  constructor(readonly sync: Collaboration) {}
  get works() {
    return this.sync.works;
  }
  async thread(c: PoolClient, scope: WorkScope, id: string, lock = false) {
    const t = (
      await c.query<Thread>(
        'SELECT * FROM comment_threads WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5' +
          (lock ? ' FOR UPDATE' : ''),
        [scope.organizationId, scope.projectId, scope.workId, scope.branchId, id],
      )
    ).rows[0];
    if (!t) throw new IdentityError(404, 'THREAD_NOT_FOUND');
    return t;
  }
  async state(c: PoolClient, id: string) {
    return (
      await c.query<{ state: Buffer; epoch: string }>(
        'SELECT state,epoch FROM collaboration_state WHERE document_id=$1',
        [id],
      )
    ).rows[0];
  }
  resolve(t: Thread, state: { state: Buffer; epoch: string } | undefined) {
    if (!state || state.epoch !== t.epoch) return { status: 'historical' as const };
    const doc = restoreText(state.state, [t.node_id]);
    try {
      const start = Y.createAbsolutePositionFromRelativePosition(
        Y.decodeRelativePosition(Buffer.from(t.start_anchor, 'base64')),
        doc,
      );
      const end = Y.createAbsolutePositionFromRelativePosition(
        Y.decodeRelativePosition(Buffer.from(t.end_anchor, 'base64')),
        doc,
      );
      if (
        !start ||
        !end ||
        start.type !== end.type ||
        !(start.type instanceof Y.Text) ||
        start.index > end.index ||
        (!start.type.toString().slice(start.index, end.index) && t.fallback)
      )
        return { status: 'historical' as const };
      return {
        status: 'active' as const,
        start: start.index,
        end: end.index,
        text: start.type.toString().slice(start.index, end.index),
      };
    } finally {
      doc.destroy();
    }
  }
  async addReply(
    c: PoolClient,
    actor: Actor,
    scope: WorkScope,
    threadId: string,
    input: ReplyInput,
  ) {
    if (
      !input.body?.trim() ||
      input.body.length > 10000 ||
      (input.mentions?.length ?? 0) > 20 ||
      (input.attachments?.length ?? 0) > 10
    )
      throw new IdentityError(422, 'REPLY_INVALID');
    const id = randomUUID();
    await c.query(
      'INSERT INTO comment_replies(id,organization_id,thread_id,author_id,body) VALUES($1,$2,$3,$4,$5)',
      [id, actor.organizationId, threadId, actor.userId, input.body],
    );
    for (const userId of new Set(input.mentions ?? [])) {
      const active = (
        await c.query(
          "SELECT u.id FROM users u JOIN memberships m ON m.user_id=u.id AND m.organization_id=u.organization_id WHERE u.organization_id=$1 AND u.id=$2 AND u.state='active' AND m.state='active'",
          [actor.organizationId, userId],
        )
      ).rowCount;
      if (
        !active ||
        !(await this.works.projects.access.check(
          { kind: 'user', organizationId: actor.organizationId, id: userId },
          'works.read',
          scope,
        ))
      )
        throw new IdentityError(422, 'MENTION_NOT_AVAILABLE');
      await c.query(
        'INSERT INTO comment_mentions(organization_id,reply_id,user_id) VALUES($1,$2,$3)',
        [actor.organizationId, id, userId],
      );
      await new Notifications(this.works.projects).enqueue(c, {
        organizationId: actor.organizationId,
        projectId: scope.projectId,
        workId: scope.workId,
        recipientId: userId,
        eventId: id,
        kind: 'mentioned',
        replyId: id,
      });
    }
    for (const asset of new Set(input.attachments ?? [])) {
      if (
        !(
          await c.query(
            'SELECT id FROM asset_versions WHERE organization_id=$1 AND project_id=$2 AND id=$3',
            [actor.organizationId, scope.projectId, asset],
          )
        ).rowCount
      )
        throw new IdentityError(422, 'ATTACHMENT_NOT_AVAILABLE');
      await c.query(
        'INSERT INTO comment_attachments(organization_id,project_id,reply_id,asset_version_id) VALUES($1,$2,$3,$4)',
        [actor.organizationId, scope.projectId, id, asset],
      );
    }
    return { id };
  }
  async create(
    actor: Actor,
    scope: WorkScope,
    input: ReplyInput & {
      documentId: string;
      epoch: string;
      revisionId: string;
      nodeId: string;
      start: number;
      end: number;
      suggestion?: string;
    },
  ) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope, true);
      const revision = await this.works.read(c, scope, input.revisionId);
      if (!revision.nodes.some((n) => n.id === input.nodeId))
        throw new IdentityError(422, 'ANCHOR_INVALID');
      const d = (
        await c.query<{ epoch: string; nodes: SnapshotNode[] }>(
          'SELECT epoch,nodes FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5 FOR SHARE',
          [scope.organizationId, scope.projectId, scope.workId, scope.branchId, input.documentId],
        )
      ).rows[0];
      const state = await this.state(c, input.documentId);
      if (
        !d ||
        d.epoch !== input.epoch ||
        state?.epoch !== input.epoch ||
        !d.nodes.some((n) => n.id === input.nodeId)
      )
        throw new IdentityError(409, 'ANCHOR_STALE');
      const doc = restoreText(
        state.state,
        d.nodes.map((n) => n.id),
      );
      try {
        const text = doc.getText(input.nodeId);
        if (
          !Number.isInteger(input.start) ||
          !Number.isInteger(input.end) ||
          input.start < 0 ||
          input.end < input.start ||
          input.end > text.length ||
          (input.suggestion?.length ?? 0) > 10000
        )
          throw new IdentityError(422, 'ANCHOR_INVALID');
        const id = randomUUID(),
          start = Buffer.from(
            Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, input.start, 0)),
          ).toString('base64'),
          end = Buffer.from(
            Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, input.end, -1)),
          ).toString('base64');
        await c.query(
          'INSERT INTO comment_threads(id,organization_id,project_id,work_id,branch_id,document_id,epoch,revision_id,node_id,start_anchor,end_anchor,fallback,suggestion,suggestion_state,author_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
          [
            id,
            actor.organizationId,
            scope.projectId,
            scope.workId,
            scope.branchId,
            input.documentId,
            input.epoch,
            input.revisionId,
            input.nodeId,
            start,
            end,
            text.toString().slice(input.start, input.end).slice(0, 500),
            input.suggestion ?? null,
            input.suggestion === undefined ? 'none' : 'pending',
            actor.userId,
          ],
        );
        await this.addReply(c, actor, scope, id, input);
        return { id, version: 1 };
      } finally {
        doc.destroy();
      }
    });
  }
  async list(actor: Actor, scope: WorkScope) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope);
      const threads = (
        await c.query<Thread>(
          'SELECT * FROM comment_threads WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 ORDER BY id LIMIT 100',
          [scope.organizationId, scope.projectId, scope.workId, scope.branchId],
        )
      ).rows;
      const items = [];
      for (const t of threads) {
        const d = (
          await c.query<{ nodes: SnapshotNode[] }>(
            'SELECT nodes FROM working_documents WHERE id=$1',
            [t.document_id],
          )
        ).rows[0];
        const anchor = d?.nodes.some((n) => n.id === t.node_id)
          ? this.resolve(t, await this.state(c, t.document_id))
          : { status: 'historical' };
        items.push({
          ...t,
          anchor,
          replies: (
            await c.query(
              'SELECT id,author_id,body,created_at FROM comment_replies WHERE thread_id=$1 ORDER BY created_at,id LIMIT 100',
              [t.id],
            )
          ).rows,
        });
      }
      return { items };
    });
  }
  async reply(actor: Actor, scope: WorkScope, id: string, input: ReplyInput) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope, true);
      await this.thread(c, scope, id);
      return this.addReply(c, actor, scope, id, input);
    });
  }
  async decide(
    actor: Actor,
    scope: WorkScope,
    id: string,
    input: { expectedVersion: number; action: 'resolve' | 'reopen' | 'accept' | 'reject' },
  ) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.authorize(c, actor, scope, true);
        await this.works.lockWork(c, scope);
        // Work lock serializes with text updates and restore before inspecting the anchor.
        const t = await this.thread(c, scope, id, true);
        if (t.version !== input.expectedVersion)
          throw new IdentityError(412, 'THREAD_VERSION_CONFLICT');
        if (input.action === 'accept') {
          if (t.suggestion_state !== 'pending' || t.suggestion === null)
            throw new IdentityError(409, 'SUGGESTION_NOT_PENDING');
          const state = await this.state(c, t.document_id),
            anchor = this.resolve(t, state);
          if (anchor.status !== 'active' || anchor.text !== t.fallback)
            throw new IdentityError(409, 'SUGGESTION_STALE');
          const doc = restoreText(state!.state, [t.node_id]);
          try {
            const vector = Y.encodeStateVector(doc),
              text = doc.getText(t.node_id);
            doc.transact(() => {
              text.delete(anchor.start, anchor.end - anchor.start);
              text.insert(anchor.start, t.suggestion!);
            });
            await this.sync.exchange(actor, scope, {
              documentId: t.document_id,
              epoch: t.epoch,
              messageId: randomUUID(),
              update: Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString('base64'),
            });
          } finally {
            doc.destroy();
          }
        }
        await c.query(
          'UPDATE comment_threads SET status=$2,suggestion_state=$3,version=version+1 WHERE id=$1',
          [
            t.id,
            input.action === 'resolve' ? 'resolved' : input.action === 'reopen' ? 'open' : t.status,
            input.action === 'accept'
              ? 'accepted'
              : input.action === 'reject'
                ? 'rejected'
                : t.suggestion_state,
          ],
        );
        return { id: t.id, version: t.version + 1 };
      },
    );
  }
}
