import { randomUUID } from 'node:crypto';
import {
  Works,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
export async function aiFixture(pool: Pool, identity: IdentityService, actor: Actor) {
  const works = new Works(pool, identity);
  const project = await works.projects.create(actor, {
    name: 'Synthetic AI',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id],
    ),
  );
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'ai.run','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id],
    ),
  );
  return { works, project };
}
