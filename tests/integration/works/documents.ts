import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  WorkingDocuments,
  Works,
  Projects,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { WorksRepository, type Pool } from '../../../packages/persistence/src/index.js';
export async function verifyDocuments(pool: Pool, identity: IdentityService, actor: Actor) {
  const projects = new Projects(pool, identity),
    works = new Works(pool, identity),
    documents = new WorkingDocuments(works);
  const p = await projects.create(actor, {
    name: 'Documents',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  const scope = await projects.run(actor, (c) =>
    new WorksRepository().create(c, actor.organizationId, p.id, 'Documents'),
  );
  await projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, p.id],
    ),
  );
  const root = randomUUID(),
    scene = randomUUID(),
    shot = randomUUID();
  const revision = await works.save(actor, scope, null, [
    { id: root, parentId: null, kind: 'root', position: 0, data: {} },
    { id: scene, parentId: root, kind: 'scene', position: 0, data: {} },
    { id: shot, parentId: scene, kind: 'shot', position: 0, data: {}, text: 'AB😀CD' },
  ]);
  const original = await works.revision(actor, scope, revision.id);
  let doc = await documents.open(actor, scope);
  assert.notEqual(doc.id, revision.id);
  const command = (cmd: Parameters<WorkingDocuments['command']>[2]['command']) =>
    documents.command(actor, scope, {
      documentId: doc.id,
      epoch: doc.epoch,
      expectedVersion: doc.version,
      command: cmd,
    });
  const raced = await Promise.allSettled([
    command({ type: 'move', nodeId: scene, parentId: root, position: 2 }),
    command({ type: 'move', nodeId: scene, parentId: root, position: 3 }),
  ]);
  assert.equal(raced.filter((r) => r.status === 'fulfilled').length, 1);
  assert.match(
    String((raced.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason),
    /DOCUMENT_VERSION_CONFLICT/,
  );
  doc = await documents.open(actor, scope);
  assert.equal(doc.nodes.find((n) => n.id === scene)!.id, scene);
  await assert.rejects(
    command({ type: 'move', nodeId: scene, parentId: shot, position: 0 }),
    /INVALID_WORK_AST/,
  );
  const newId = randomUUID();
  doc = await command({ type: 'split', nodeId: shot, newId, offset: 3 });
  assert.equal(doc.nodes.find((n) => n.id === shot)!.text, 'AB😀');
  assert.equal(
    (doc.nodes.find((n) => n.id === newId)!.data.provenance as { sourceId: string }).sourceId,
    shot,
  );
  doc = await command({ type: 'merge', nodeId: shot, sourceId: newId });
  assert.equal(doc.nodes.find((n) => n.id === shot)!.text, 'AB😀CD');
  assert.deepEqual(
    (doc.nodes.find((n) => n.id === shot)!.data.provenance as { sourceIds: string[] }).sourceIds,
    [shot, newId],
  );
  await assert.rejects(
    documents.command(actor, scope, {
      documentId: revision.id,
      epoch: doc.epoch,
      expectedVersion: doc.version,
      command: { type: 'update', nodeId: shot, data: {} },
    }),
    /DOCUMENT_NOT_FOUND/,
  );
  assert.deepEqual(await works.revision(actor, scope, revision.id), original);
}
