import { randomUUID } from 'node:crypto';
import { validateSnapshot, type SnapshotNode } from '@vega/domain';
import type { WorkScope } from '@vega/persistence';
import { IdentityError, type Actor } from '../identity/service.js';
import { Works } from './service.js';
export type StructuralCommand =
  | { type: 'move'; nodeId: string; parentId: string; position: number }
  | { type: 'update'; nodeId: string; data: Record<string, unknown>; text?: string }
  | { type: 'split'; nodeId: string; newId: string; offset: number }
  | { type: 'merge'; nodeId: string; sourceId: string };
export interface WorkingDocument {
  id: string;
  epoch: string;
  version: number;
  nodes: SnapshotNode[];
}
export class WorkingDocuments {
  constructor(readonly works: Works) {}
  async open(actor: Actor, scope: WorkScope) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope, true);
      const work = await this.works.lockWork(c, scope);
      if (!['working', 'editing'].includes(work.state))
        throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
      const existing = (
        await c.query<WorkingDocument>(
          'SELECT id,epoch,version,nodes FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
          [scope.organizationId, scope.projectId, scope.workId, scope.branchId],
        )
      ).rows[0];
      if (existing) return existing;
      const branch = (
        await c.query<{ head_revision_id: string | null }>(
          'SELECT head_revision_id FROM work_branches WHERE id=$1',
          [scope.branchId],
        )
      ).rows[0]!;
      const nodes = branch.head_revision_id
        ? (await this.works.read(c, scope, branch.head_revision_id)).nodes
        : [{ id: randomUUID(), parentId: null, kind: 'root' as const, position: 0, data: {} }];
      const doc = { id: randomUUID(), epoch: randomUUID(), version: 1, nodes };
      await c.query(
        'INSERT INTO working_documents(id,organization_id,project_id,work_id,branch_id,epoch,nodes) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          doc.id,
          scope.organizationId,
          scope.projectId,
          scope.workId,
          scope.branchId,
          doc.epoch,
          JSON.stringify(nodes),
        ],
      );
      return doc;
    });
  }
  async command(
    actor: Actor,
    scope: WorkScope,
    input: {
      documentId: string;
      epoch: string;
      expectedVersion: number;
      command: StructuralCommand;
    },
  ) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope, true);
      const work = await this.works.lockWork(c, scope);
      if (!['working', 'editing'].includes(work.state))
        throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
      const doc = (
        await c.query<WorkingDocument>(
          'SELECT id,epoch,version,nodes FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5 FOR UPDATE',
          [scope.organizationId, scope.projectId, scope.workId, scope.branchId, input.documentId],
        )
      ).rows[0];
      if (!doc) throw new IdentityError(404, 'DOCUMENT_NOT_FOUND');
      if (doc.epoch !== input.epoch || doc.version !== input.expectedVersion)
        throw new IdentityError(412, 'DOCUMENT_VERSION_CONFLICT');
      if (
        (
          await c.query('SELECT document_id FROM collaboration_state WHERE document_id=$1', [
            doc.id,
          ])
        ).rowCount
      )
        throw new IdentityError(409, 'USE_COLLABORATIVE_COMMAND');
      const cmd = input.command,
        nodes = doc.nodes,
        node = nodes.find((n) => n.id === cmd.nodeId);
      if (!node) throw new IdentityError(422, 'NODE_NOT_FOUND');
      if (cmd.type === 'move') {
        node.parentId = cmd.parentId;
        node.position = cmd.position;
      } else if (cmd.type === 'update') {
        node.data = cmd.data;
        if (cmd.text !== undefined) node.text = cmd.text;
      } else if (cmd.type === 'split') {
        if (
          node.kind === 'root' ||
          nodes.some((n) => n.id === cmd.newId) ||
          !Number.isInteger(cmd.offset) ||
          cmd.offset < 0 ||
          cmd.offset > Array.from(node.text ?? '').length
        )
          throw new IdentityError(422, 'SPLIT_INVALID');
        const chars = Array.from(node.text ?? '');
        const text = chars.slice(cmd.offset).join('');
        node.text = chars.slice(0, cmd.offset).join('');
        for (const n of nodes)
          if (n.parentId === node.parentId && n.position > node.position) n.position++;
        nodes.push({
          ...node,
          id: cmd.newId,
          position: node.position + 1,
          text,
          data: {
            ...node.data,
            provenance: { operation: 'split', sourceId: node.id, offset: cmd.offset },
          },
        });
      } else if (cmd.type === 'merge') {
        const source = nodes.find((n) => n.id === cmd.sourceId);
        if (
          !source ||
          source.id === node.id ||
          source.kind !== node.kind ||
          source.parentId !== node.parentId ||
          node.kind === 'root' ||
          nodes.some((n) => n.parentId === source.id)
        )
          throw new IdentityError(422, 'MERGE_INVALID');
        node.text = (node.text ?? '') + (source.text ?? '');
        node.data = {
          ...node.data,
          provenance: { operation: 'merge', sourceIds: [node.id, source.id] },
        };
        nodes.splice(nodes.indexOf(source), 1);
      } else throw new IdentityError(422, 'COMMAND_INVALID');
      try {
        validateSnapshot(nodes);
      } catch {
        throw new IdentityError(422, 'INVALID_WORK_AST');
      }
      await c.query('UPDATE working_documents SET nodes=$2,version=version+1 WHERE id=$1', [
        doc.id,
        JSON.stringify(nodes),
      ]);
      await c.query(
        'INSERT INTO document_commands(id,organization_id,document_id,epoch,version,command,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          randomUUID(),
          actor.organizationId,
          doc.id,
          doc.epoch,
          doc.version + 1,
          JSON.stringify(cmd),
          actor.userId,
        ],
      );
      return { ...doc, version: doc.version + 1, nodes };
    });
  }
}
