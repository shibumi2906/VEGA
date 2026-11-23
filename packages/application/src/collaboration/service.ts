import { createHash, randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { canonicalJson, type SnapshotNode } from '@vega/domain';
import { restoreText, validateTextState, type WorkScope } from '@vega/persistence';
import { type Actor, IdentityError } from '../identity/service.js';
import { WorkingDocuments, type WorkingDocument } from '../works/documents.js';
import { Works } from '../works/service.js';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export interface TextRequest {
  documentId: string;
  epoch: string;
  vector?: string;
  messageId?: string;
  update?: string;
}
export class Collaboration {
  readonly ownerId = randomUUID();
  constructor(readonly works: Works) {}
  /** Server-authored text proposal, under the same document/state locks as peer updates.
   * Keeps the current room owner, fencing token, epoch and Yjs history intact. */
  applyNativeSnapshot(
    actor: Actor,
    scope: WorkScope,
    expectedHead: string,
    before: SnapshotNode[],
    after: SnapshotNode[],
  ) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, scope.projectId, 'works.write');
        await this.works.authorize(c, actor, scope, true);
        const work = await this.works.lockWork(c, scope);
        if (!['working', 'editing'].includes(work.state))
          throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
        const d = (
          await c.query<
            WorkingDocument & {
              state: Buffer;
              state_epoch: string;
              sequence: number;
              fencing_token: string;
            }
          >(
            'SELECT d.id,d.epoch,d.version,d.nodes,s.state,s.epoch AS state_epoch,s.sequence,s.fencing_token FROM working_documents d JOIN collaboration_state s ON s.document_id=d.id WHERE d.organization_id=$1 AND d.project_id=$2 AND d.work_id=$3 AND d.branch_id=$4 FOR UPDATE OF d,s',
            [scope.organizationId, scope.projectId, scope.workId, scope.branchId],
          )
        ).rows[0];
        if (!d || d.epoch !== d.state_epoch)
          throw new IdentityError(409, 'NATIVE_COLLABORATIVE_EPOCH_STALE');
        const sorted = (nodes: SnapshotNode[]) =>
          nodes.slice().sort((a, b) => a.id.localeCompare(b.id));
        if (canonicalJson(sorted(d.nodes)) !== canonicalJson(sorted(before)))
          throw new IdentityError(409, 'NATIVE_SNAPSHOT_REQUIRED');
        const structure = (nodes: SnapshotNode[]) =>
          sorted(nodes).map((n) => ({
            id: n.id,
            kind: n.kind,
            parentId: n.parentId,
            position: n.position,
          }));
        if (canonicalJson(structure(before)) !== canonicalJson(structure(after)))
          throw new IdentityError(409, 'NATIVE_COLLABORATIVE_STRUCTURE');
        const doc = restoreText(
          d.state,
          d.nodes.map((n) => n.id),
        );
        try {
          for (const n of d.nodes)
            if (doc.getText(n.id).toString() !== (n.text ?? ''))
              throw new IdentityError(409, 'NATIVE_SNAPSHOT_REQUIRED');
          doc.transact(() => {
            for (const n of after) {
              const text = doc.getText(n.id),
                value = n.text ?? '';
              if (text.toString() !== value) {
                text.delete(0, text.length);
                text.insert(0, value);
              }
            }
          });
          const state = Buffer.from(Y.encodeStateAsUpdate(doc)),
            sequence = d.sequence + 1;
          const revision = await this.works.save(actor, scope, expectedHead, after);
          await c.query('UPDATE working_documents SET nodes=$2,version=version+1 WHERE id=$1', [
            d.id,
            JSON.stringify(after),
          ]);
          await c.query(
            'UPDATE collaboration_state SET state=$2,sequence=$3 WHERE document_id=$1',
            [d.id, state, sequence],
          );
          await c.query(
            'INSERT INTO collaboration_checkpoints(organization_id,project_id,work_id,document_id,epoch,sequence,revision_id,state,fencing_token,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
            [
              scope.organizationId,
              scope.projectId,
              scope.workId,
              d.id,
              d.epoch,
              sequence,
              revision.id,
              state,
              d.fencing_token,
              actor.userId,
            ],
          );
          return revision;
        } finally {
          doc.destroy();
        }
      },
    );
  }
  async exchange(actor: Actor, scope: WorkScope, input: TextRequest) {
    if (
      !uuid.test(input.documentId) ||
      !uuid.test(input.epoch) ||
      (input.messageId && !uuid.test(input.messageId))
    )
      throw new IdentityError(422, 'MESSAGE_INVALID');
    return this.works.projects.run(actor, async (c) => {
      if (scope.organizationId !== actor.organizationId)
        throw new IdentityError(404, 'WORK_NOT_FOUND');
      // Read and lock the same scope once. Project/work/document locks and the current
      // grant check are retained; no authority or content is cached between messages.
      const d = (
        await c.query<WorkingDocument & { work_state: string; project_status: string }>(
          `SELECT d.id,d.epoch,d.version,d.nodes,w.state AS work_state,p.status AS project_status
           FROM projects p JOIN works w ON w.organization_id=p.organization_id AND w.project_id=p.id
           JOIN work_branches b ON b.organization_id=w.organization_id AND b.project_id=w.project_id AND b.work_id=w.id
           JOIN working_documents d ON d.organization_id=b.organization_id AND d.project_id=b.project_id AND d.work_id=b.work_id AND d.branch_id=b.id
           WHERE d.organization_id=$1 AND d.project_id=$2 AND d.work_id=$3 AND d.branch_id=$4 AND d.id=$5
           FOR SHARE OF p FOR UPDATE OF w,d`,
          [scope.organizationId, scope.projectId, scope.workId, scope.branchId, input.documentId],
        )
      ).rows[0];
      if (!d) {
        // Preserve the scoped not-found contract without extra reads on the ACK path.
        await this.works.authorize(c, actor, scope, true);
        throw new IdentityError(404, 'DOCUMENT_NOT_FOUND');
      }
      await this.works.projects.access.require(
        c,
        this.works.projects.principal(actor),
        'works.write',
        scope,
      );
      if (d.project_status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      if (!['working', 'editing'].includes(d.work_state))
        throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
      if (d.epoch !== input.epoch) throw new IdentityError(409, 'STALE_EPOCH');
      const ids = new Set(d.nodes.map((n) => n.id));
      type State = {
        epoch: string;
        state: Buffer;
        sequence: number;
        owner_id: string;
        available: boolean;
        fencing_token: string;
      };
      let s = (
        await c.query<State>(
          'SELECT *,lease_until<=clock_timestamp() AS available FROM collaboration_state WHERE document_id=$1 FOR UPDATE',
          [d.id],
        )
      ).rows[0];
      if (!s) {
        const seed = new Y.Doc();
        for (const n of d.nodes) seed.getText(n.id).insert(0, n.text ?? '');
        try {
          s = (
            await c.query<State>(
              "INSERT INTO collaboration_state(organization_id,document_id,epoch,state,owner_id,lease_until) VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '5 seconds') RETURNING *,false AS available",
              [
                scope.organizationId,
                d.id,
                d.epoch,
                Buffer.from(Y.encodeStateAsUpdate(seed)),
                this.ownerId,
              ],
            )
          ).rows[0]!;
        } finally {
          seed.destroy();
        }
      }
      if (s.owner_id !== this.ownerId && !s.available)
        throw new IdentityError(409, 'ROOM_OWNER_BUSY');
      const token = Number(s.fencing_token) + (s.owner_id === this.ownerId ? 0 : 1);
      // A restored working document invalidates every old update and seeds a new CRDT epoch.
      let state = s.state,
        sequence = s.sequence;
      if (s.epoch !== d.epoch) {
        const fresh = new Y.Doc();
        for (const n of d.nodes) fresh.getText(n.id).insert(0, n.text ?? '');
        state = Buffer.from(Y.encodeStateAsUpdate(fresh));
        fresh.destroy();
        sequence = 0;
      }
      let ack: { messageId: string; sequence: number } | null = null;
      const doc = restoreText(state, ids);
      const inactive = new Map(
        [...doc.share.keys()]
          .filter((id) => !ids.has(id))
          .map((id) => [id, doc.getText(id).toString()]),
      );
      const allowedIds = new Set([...ids, ...inactive.keys()]);
      try {
        if (input.update !== undefined) {
          if (!input.messageId || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.update))
            throw new IdentityError(422, 'MESSAGE_INVALID');
          const bytes = Buffer.from(input.update, 'base64');
          if (bytes.length > 65536 || bytes.length === 0)
            throw new IdentityError(413, 'UPDATE_LIMIT');
          const hash = createHash('sha256').update(bytes).digest('hex');
          const old = (
            await c.query<{ sequence: number; update_hash: string }>(
              'SELECT sequence,update_hash FROM collaboration_updates WHERE document_id=$1 AND epoch=$2 AND message_id=$3',
              [d.id, d.epoch, input.messageId],
            )
          ).rows[0];
          if (old) {
            if (old.update_hash !== hash) throw new IdentityError(409, 'MESSAGE_ID_REUSED');
            ack = { messageId: input.messageId, sequence: old.sequence };
          } else {
            try {
              Y.applyUpdate(doc, bytes);
              validateTextState(doc, allowedIds);
              for (const [id, text] of inactive)
                if (doc.getText(id).toString() !== text) throw new Error('REMOVED_NODE');
            } catch {
              throw new IdentityError(422, 'UPDATE_INVALID');
            }
            sequence++;
            state = Buffer.from(Y.encodeStateAsUpdate(doc));
            ack = { messageId: input.messageId, sequence };
          }
          await c.query(
            "UPDATE collaboration_state SET epoch=$2,sequence=$3,state=$4,owner_id=$5,fencing_token=$6,lease_until=clock_timestamp()+interval '5 seconds' WHERE document_id=$1",
            [d.id, d.epoch, sequence, state, this.ownerId, token],
          );
          // Keep structural commands and snapshots on the same materialized text.
          for (const n of d.nodes)
            if (doc.getText(n.id).length || n.text !== undefined)
              n.text = doc.getText(n.id).toString();
          if (!old)
            await c.query(
              `WITH ledger AS (
            INSERT INTO collaboration_updates(organization_id,document_id,epoch,message_id,sequence,update_hash,actor_id,fencing_token)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING document_id,epoch,message_id,sequence
          ), payload AS (
            INSERT INTO collaboration_payloads(organization_id,document_id,epoch,message_id,sequence,bytes)
            SELECT $1,document_id,epoch,message_id,sequence,$9 FROM ledger RETURNING document_id
          ) UPDATE working_documents SET nodes=$10 WHERE id=$2 AND EXISTS(SELECT 1 FROM payload)`,
              [
                scope.organizationId,
                d.id,
                d.epoch,
                input.messageId,
                sequence,
                hash,
                actor.userId,
                token,
                bytes,
                JSON.stringify(d.nodes),
              ],
            );
        } else
          await c.query(
            "UPDATE collaboration_state SET epoch=$2,sequence=$3,state=$4,owner_id=$5,fencing_token=$6,lease_until=clock_timestamp()+interval '5 seconds' WHERE document_id=$1",
            [d.id, d.epoch, sequence, state, this.ownerId, token],
          );
        let vector: Uint8Array | undefined;
        if (input.vector) {
          if (input.vector.length > 90000) throw new IdentityError(413, 'VECTOR_LIMIT');
          vector = Buffer.from(input.vector, 'base64');
        }
        let update: Uint8Array;
        try {
          update = Y.encodeStateAsUpdate(doc, vector);
        } catch {
          throw new IdentityError(422, 'VECTOR_INVALID');
        }
        return {
          epoch: d.epoch,
          sequence,
          ack,
          update: Buffer.from(update).toString('base64'),
          nodes: d.nodes,
          version: d.version,
        };
      } finally {
        doc.destroy();
      }
    });
  }
  async snapshot(
    actor: Actor,
    scope: WorkScope,
    input: { documentId: string; epoch: string; sequence: number; expectedHead: string | null },
  ) {
    await this.exchange(actor, scope, { documentId: input.documentId, epoch: input.epoch });
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope, true);
      const work = await this.works.lockWork(c, scope);
      if (!['working', 'editing'].includes(work.state))
        throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
      const d = (
        await c.query<WorkingDocument>(
          'SELECT id,epoch,version,nodes FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5 FOR UPDATE',
          [scope.organizationId, scope.projectId, scope.workId, scope.branchId, input.documentId],
        )
      ).rows[0];
      if (!d || d.epoch !== input.epoch) throw new IdentityError(409, 'STALE_EPOCH');
      const s = (
        await c.query<{
          state: Buffer;
          sequence: number;
          fencing_token: string;
          owner_id: string;
          valid: boolean;
        }>(
          'SELECT *,lease_until>clock_timestamp() AS valid FROM collaboration_state WHERE document_id=$1 FOR UPDATE',
          [d.id],
        )
      ).rows[0]!;
      if (s.owner_id !== this.ownerId || !s.valid)
        throw new IdentityError(409, 'STALE_COLLABORATION_FENCE');
      if (s.sequence !== input.sequence) throw new IdentityError(412, 'BARRIER_SEQUENCE_CONFLICT');
      const old = (
        await c.query<{ revision_id: string }>(
          'SELECT revision_id FROM collaboration_checkpoints WHERE document_id=$1 AND epoch=$2 AND sequence=$3',
          [d.id, d.epoch, s.sequence],
        )
      ).rows[0];
      if (old) {
        const head = (
          await c.query<{ head_revision_id: string | null }>(
            'SELECT head_revision_id FROM work_branches WHERE id=$1',
            [scope.branchId],
          )
        ).rows[0]!;
        if (head.head_revision_id !== old.revision_id)
          throw new IdentityError(412, 'BARRIER_HEAD_MOVED');
        return { ...(await this.works.read(c, scope, old.revision_id)), sequence: s.sequence };
      }
      const doc = restoreText(
        s.state,
        d.nodes.map((n) => n.id),
      );
      try {
        for (const n of d.nodes)
          if (n.text !== undefined || doc.getText(n.id).length)
            n.text = doc.getText(n.id).toString();
      } finally {
        doc.destroy();
      }
      const revision = await this.works.repository.snapshot(c, scope, input.expectedHead, d.nodes);
      await c.query(
        'INSERT INTO collaboration_checkpoints(organization_id,project_id,work_id,document_id,epoch,sequence,revision_id,state,fencing_token,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [
          scope.organizationId,
          scope.projectId,
          scope.workId,
          d.id,
          d.epoch,
          s.sequence,
          revision.id,
          s.state,
          s.fencing_token,
          actor.userId,
        ],
      );
      const event = randomUUID();
      await c.query(
        "INSERT INTO outbox_events(id,organization_id,aggregate_id,aggregate_version,type,schema_version,correlation_id,actor_id,payload) VALUES($1,$2,$3,1,'works.revision.created',1,($1::uuid)::text,$4,$5)",
        [
          event,
          scope.organizationId,
          revision.id,
          actor.userId,
          JSON.stringify({
            revisionId: revision.id,
            hash: revision.hash,
            documentId: d.id,
            epoch: d.epoch,
            sequence: s.sequence,
          }),
        ],
      );
      await c.query('INSERT INTO outbox_delivery(event_id,organization_id) VALUES($1,$2)', [
        event,
        scope.organizationId,
      ]);
      await c.query(
        'DELETE FROM collaboration_payloads WHERE document_id=$1 AND epoch=$2 AND sequence<=$3',
        [d.id, d.epoch, s.sequence],
      );
      return { ...revision, sequence: s.sequence };
    });
  }

  open(actor: Actor, scope: WorkScope) {
    return new WorkingDocuments(this.works).open(actor, scope);
  }
}
