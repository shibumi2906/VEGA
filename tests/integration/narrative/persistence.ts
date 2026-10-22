import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Narratives,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { narrativeTemplate } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { aiFixture } from '../ai/fixture.js';
export async function verifyNarrativePersistence(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
) {
  const f = await aiFixture(pool, identity, actor),
    service = new Narratives(f.works.projects),
    d = narrativeTemplate(randomUUID),
    first = await service.save(actor, f.project.id, { document: d, expectedVersion: 0 }),
    other = narrativeTemplate(randomUUID);
  await service.save(actor, f.project.id, { document: other, expectedVersion: 0 });
  await assert.rejects(
    f.works.projects.run(actor, (c) =>
      c.query(
        'INSERT INTO narrative_edges(organization_id,project_id,graph_revision_id,edge_id,from_node,to_node,document) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          actor.organizationId,
          f.project.id,
          first.id,
          randomUUID(),
          d.entry,
          other.nodes[0]!.id,
          '{}',
        ],
      ),
    ),
    (e: unknown) => (e as { code: string }).code === '23503',
  );
  const cross = structuredClone(d);
  cross.edges[0]!.to = other.entry;
  await assert.rejects(
    service.save(actor, f.project.id, { document: cross, expectedVersion: 0 }),
    /SAME_GRAPH_REQUIRED/,
  );
  const changed = structuredClone(d);
  changed.nodes[0]!.text = 'Manual edit';
  const second = await service.save(actor, f.project.id, {
    document: changed,
    documentId: first.documentId,
    expectedVersion: 1,
  });
  assert.equal(second.version, 2);
  assert.deepEqual((await service.get(actor, f.project.id, first.id)).document, d);
  await assert.rejects(
    service.save(actor, f.project.id, {
      document: d,
      documentId: first.documentId,
      expectedVersion: 1,
    }),
    /VERSION_CONFLICT/,
  );
  await assert.rejects(
    f.works.projects.run(actor, (c) =>
      c.query("UPDATE narrative_graphs SET document='{}' WHERE id=$1", [first.id]),
    ),
  );
}
