import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Works,
  Projects,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { WorksRepository, type Pool } from '../../../packages/persistence/src/index.js';
import type { SnapshotNode } from '../../../packages/domain/dist/index.js';
type Response = {
  status: number;
  json: Record<string, unknown>;
  headers: import('node:http').IncomingHttpHeaders;
};
export async function verifyRevisions(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  request: (
    method: string,
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ) => Promise<Response>,
) {
  const projects = new Projects(pool, identity),
    works = new Works(pool, identity);
  const project = await projects.create(actor, {
    name: 'Stage 31 snapshots',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  const scope = await projects.run(actor, (client) =>
    new WorksRepository().create(client, actor.organizationId, project.id, 'Stage 31'),
  );
  await projects.run(actor, (client) =>
    client.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id],
    ),
  );
  const base =
    '/../projects/' + project.id + '/works/' + scope.workId + '/branches/' + scope.branchId;
  const root = randomUUID(),
    scene = randomUUID(),
    other = randomUUID(),
    shot = randomUUID(),
    deleted = randomUUID(),
    added = randomUUID();
  const nodes: SnapshotNode[] = [
    { id: root, parentId: null, kind: 'root', position: 0, data: {} },
    { id: scene, parentId: root, kind: 'scene', position: 0, data: {} },
    { id: other, parentId: root, kind: 'scene', position: 1, data: {} },
    {
      id: shot,
      parentId: scene,
      kind: 'shot',
      position: 0,
      data: { type: 'action' },
      text: 'original UTF-8 العربية',
    },
    { id: deleted, parentId: scene, kind: 'comment', position: 1, data: {} },
  ];
  const head = await request('GET', base + '/head');
  assert.equal(head.headers.etag, '"head-empty"');
  assert.equal((await request('POST', base + '/revisions', { nodes })).status, 428);
  assert.equal(
    (await request('POST', base + '/revisions', { nodes }, { 'if-match': '*' })).status,
    412,
  );
  const first = await request(
    'POST',
    base + '/revisions',
    { nodes },
    { 'if-match': String(head.headers.etag) },
  );
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const changed = nodes
    .filter((n) => n.id !== deleted)
    .map((n) =>
      n.id === shot
        ? { ...n, parentId: other, data: { type: 'dialogue' }, text: 'new' }
        : n.id === scene
          ? { ...n, position: 1 }
          : n.id === other
            ? { ...n, position: 0 }
            : n,
    );
  changed.push({ id: added, parentId: scene, kind: 'comment', position: 0, data: {} });
  const second = await request(
    'POST',
    base + '/revisions',
    { nodes: changed },
    { 'if-match': String(first.headers.etag) },
  );
  assert.equal(second.status, 200, JSON.stringify(second.json));
  const diff = await request(
    'GET',
    base + '/diff?from=' + String(first.json.id) + '&to=' + String(second.json.id),
  );
  assert.equal(diff.status, 200);
  const changes = diff.json.changes as { type: string; nodeId: string }[];
  for (const type of ['move', 'type-change', 'update'])
    assert.ok(changes.some((c) => c.nodeId === shot && c.type === type));
  assert.ok(changes.some((c) => c.nodeId === scene && c.type === 'move'));
  assert.equal(
    changes.some((c) => c.nodeId === scene && ['add', 'delete'].includes(c.type)),
    false,
  );
  assert.ok(changes.some((c) => c.nodeId === deleted && c.type === 'delete'));
  assert.ok(changes.some((c) => c.nodeId === added && c.type === 'add'));
  const count = async () =>
    projects.run(
      actor,
      async (c) =>
        (
          await c.query('SELECT count(*)::int AS n FROM work_revisions WHERE work_id=$1', [
            scope.workId,
          ])
        ).rows[0].n,
    );
  const before = await count();
  const invalids: SnapshotNode[][] = [
    [],
    [...nodes, nodes[0]!],
    nodes.map((n) => (n.id === shot ? { ...n, parentId: randomUUID() } : n)),
    nodes.map((n) => (n.id === scene ? { ...n, parentId: shot } : n)),
    nodes.map((n) => (n.id === shot ? { ...n, parentId: root } : n)),
    nodes.map((n) => (n.id === other ? { ...n, position: 0 } : n)),
  ];
  for (const invalid of invalids)
    await assert.rejects(
      works.save(actor, scope, String(second.json.id), invalid),
      /INVALID_WORK_AST/,
    );
  assert.equal(await count(), before);
  const source = await works.revision(actor, scope, String(first.json.id));
  const restored = await request(
    'POST',
    base + '/restore',
    { revisionId: first.json.id },
    { 'if-match': String(second.headers.etag) },
  );
  assert.equal(restored.status, 200, JSON.stringify(restored.json));
  assert.notEqual(restored.json.id, first.json.id);
  const restoredRevision = await works.revision(actor, scope, String(restored.json.id));
  assert.deepEqual(restoredRevision.nodes, source.nodes);
  assert.deepEqual(restoredRevision.parents, [second.json.id, first.json.id]);
  assert.deepEqual(await works.revision(actor, scope, source.id), source);
  assert.equal(
    (
      await request(
        'POST',
        base + '/restore',
        { revisionId: first.json.id },
        { 'if-match': String(second.headers.etag) },
      )
    ).status,
    412,
  );
  const raced = await Promise.all(
    [1, 2].map(() =>
      request(
        'POST',
        base + '/revisions',
        { nodes },
        { 'if-match': String(restored.headers.etag) },
      ),
    ),
  );
  assert.deepEqual(raced.map((r) => r.status).sort(), [200, 412]);
  assert.equal((await request('PATCH', base + '/revisions/' + source.id, { nodes })).status, 404);
  const foreign = await projects.run(actor, (c) =>
    new WorksRepository().create(c, actor.organizationId, project.id, 'Other work'),
  );
  const foreignRevision = await projects.run(actor, (c) =>
    new WorksRepository().snapshot(c, foreign, null, [
      { id: randomUUID(), parentId: null, kind: 'root', position: 0, data: {} },
    ]),
  );
  await assert.rejects(works.revision(actor, scope, foreignRevision.id), /REVISION_NOT_FOUND/);
  const current = await works.head(actor, scope);
  await assert.rejects(
    works.save(actor, scope, current.head, { restore: foreignRevision.id }),
    /REVISION_NOT_FOUND/,
  );
  await projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.write','deny',$4,$5,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id, scope.workId],
    ),
  );
  assert.equal(
    (await request('POST', base + '/revisions', { nodes }, { 'if-match': current.etag })).status,
    403,
  );
  await assert.rejects(
    works.head({ ...actor, organizationId: randomUUID() }, scope),
    /WORK_NOT_FOUND/,
  );
}
