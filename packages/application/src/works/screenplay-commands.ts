import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { applySceneCommand, type SceneCommand } from '@vega/domain/screenplay';
import { validateSnapshot, type SnapshotNode } from '@vega/domain';
import { restoreText, type WorkScope } from '@vega/persistence';
import { IdentityError, type Actor } from '../identity/service.js';
import { Collaboration } from '../collaboration/service.js';
import type { WorkingDocument } from './documents.js';
export class ScreenplayCommands {
  constructor(readonly sync: Collaboration) {}
  async apply(
    actor: Actor,
    scope: WorkScope,
    input: {
      documentId: string;
      epoch: string;
      expectedVersion: number;
      sequence: number;
      command: SceneCommand | { type: 'undo'; commandId: string };
    },
  ) {
    return this.sync.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const works = this.sync.works;
        await works.authorize(c, actor, scope, true);
        const work = await works.lockWork(c, scope);
        if (!['working', 'editing'].includes(work.state))
          throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
        const d = (
          await c.query<WorkingDocument>(
            'SELECT id,epoch,version,nodes FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5 FOR UPDATE',
            [scope.organizationId, scope.projectId, scope.workId, scope.branchId, input.documentId],
          )
        ).rows[0];
        if (!d || d.epoch !== input.epoch || d.version !== input.expectedVersion)
          throw new IdentityError(412, 'DOCUMENT_VERSION_CONFLICT');
        const current = await this.sync.exchange(actor, scope, {
          documentId: d.id,
          epoch: d.epoch,
        });
        if (current.sequence !== input.sequence)
          throw new IdentityError(412, 'STRUCTURE_SEQUENCE_CONFLICT');
        const s = (
          await c.query<{ state: Buffer }>(
            'SELECT state FROM collaboration_state WHERE document_id=$1 FOR UPDATE',
            [d.id],
          )
        ).rows[0]!;
        const before = d.nodes.map(({ text: _, ...n }) => {
            void _;
            return n;
          }),
          cmd = input.command;
        let nodes: SnapshotNode[];
        if (cmd.type === 'undo') {
          const old = (
            await c.query<{
              actor_id: string;
              version: number;
              sequence: number;
              before_structure: SnapshotNode[];
            }>('SELECT * FROM screenplay_commands WHERE document_id=$1 AND epoch=$2 AND id=$3', [
              d.id,
              d.epoch,
              cmd.commandId,
            ])
          ).rows[0];
          if (
            !old ||
            old.actor_id !== actor.userId ||
            old.version !== d.version ||
            old.sequence !== current.sequence
          )
            throw new IdentityError(412, 'UNDO_STALE');
          nodes = old.before_structure.map((n) => {
            const text = d.nodes.find((x) => x.id === n.id)?.text;
            return { ...n, ...(text !== undefined ? { text } : {}) };
          });
        } else {
          try {
            nodes = applySceneCommand(d.nodes, cmd);
          } catch {
            throw new IdentityError(422, 'SCENE_COMMAND_INVALID');
          }
        }
        try {
          validateSnapshot(nodes);
        } catch {
          throw new IdentityError(422, 'INVALID_WORK_AST');
        }
        const doc = restoreText(
          s.state,
          d.nodes.map((n) => n.id),
        );
        try {
          for (const n of nodes)
            if (!d.nodes.some((old) => old.id === n.id)) doc.getText(n.id).insert(0, n.text ?? '');
          await c.query(
            'UPDATE collaboration_state SET state=$2,sequence=sequence+1 WHERE document_id=$1',
            [d.id, Buffer.from(Y.encodeStateAsUpdate(doc))],
          );
        } finally {
          doc.destroy();
        }
        const id = randomUUID();
        await c.query('UPDATE working_documents SET nodes=$2,version=version+1 WHERE id=$1', [
          d.id,
          JSON.stringify(nodes),
        ]);
        await c.query(
          'INSERT INTO screenplay_commands(id,organization_id,document_id,epoch,version,sequence,actor_id,command,before_structure) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            id,
            actor.organizationId,
            d.id,
            d.epoch,
            d.version + 1,
            current.sequence + 1,
            actor.userId,
            JSON.stringify(cmd),
            JSON.stringify(before),
          ],
        );
        return {
          id,
          document: { ...d, nodes, version: d.version + 1 },
          sequence: current.sequence + 1,
        };
      },
    );
  }
}
