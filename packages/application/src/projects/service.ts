import { randomUUID } from 'node:crypto';
import { UnitOfWork, type Pool, type PoolClient } from '@vega/persistence';
import { allowed, type Action, type Principal } from '@vega/domain';
import { IdentityError, type Actor, type IdentityService } from '../identity/service.js';
import { AccessService } from '../access/service.js';

export interface Project {
  id: string;
  organization_id: string;
  name: string;
  rights_holder_kind: 'person' | 'organization';
  rights_holder_name: string;
  status: 'active' | 'archived' | 'deleting';
  previous_status: 'active' | 'archived' | null;
  version: number;
  approver_membership_id: string;
}
export class Projects {
  readonly uow: UnitOfWork;
  readonly access: AccessService;
  constructor(
    readonly pool: Pool,
    readonly identity: IdentityService,
  ) {
    this.uow = new UnitOfWork(pool);
    this.access = new AccessService(pool, identity);
  }
  principal(actor: Actor): Principal {
    return { kind: 'user', id: actor.userId, organizationId: actor.organizationId };
  }
  async run<T>(actor: Actor, work: (client: PoolClient) => Promise<T>): Promise<T> {
    return await this.uow.run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      work,
    );
  }
  async load(
    client: PoolClient,
    actor: Actor,
    id: string,
    action: Action,
    lock = false,
  ): Promise<Project> {
    const project = (
      await client.query<Project>(
        'SELECT * FROM projects WHERE id=$1 AND organization_id=$2' + (lock ? ' FOR UPDATE' : ''),
        [id, actor.organizationId],
      )
    ).rows[0];
    if (!project) throw new IdentityError(404, 'PROJECT_NOT_FOUND');
    await this.access.require(client, this.principal(actor), action, {
      organizationId: actor.organizationId,
      projectId: id,
    });
    return project;
  }
  async loadActive(
    client: PoolClient,
    actor: Actor,
    id: string,
    action: Action = 'works.write',
    lock = true,
  ) {
    const project = await this.load(client, actor, id, action, lock);
    if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
    return project;
  }
  private async membership(
    client: PoolClient,
    actor: Actor,
    projectId: string,
    userId: string,
  ): Promise<string> {
    const user = await client.query(
      "SELECT u.id FROM users u JOIN memberships m ON m.user_id=u.id AND m.organization_id=u.organization_id WHERE u.id=$1 AND u.organization_id=$2 AND u.state='active' AND m.state='active' FOR SHARE OF u,m",
      [userId, actor.organizationId],
    );
    if (!user.rowCount) throw new IdentityError(422, 'MEMBER_UNAVAILABLE');
    const id = randomUUID();
    return (
      await client.query<{ id: string }>(
        "INSERT INTO project_memberships(id,organization_id,project_id,user_id) VALUES($1,$2,$3,$4) ON CONFLICT(organization_id,project_id,user_id) DO UPDATE SET state='active' RETURNING id",
        [id, actor.organizationId, projectId, userId],
      )
    ).rows[0]!.id;
  }
  private async grant(
    client: PoolClient,
    actor: Actor,
    id: string,
    userId: string,
    action: Action,
  ) {
    await client.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,$4,'allow',$5,$6)",
      [randomUUID(), actor.organizationId, userId, action, id, actor.userId],
    );
  }
  async create(
    actor: Actor,
    input: {
      name: string;
      approverUserId: string;
      rightsHolder: { kind: 'person' | 'organization'; name: string };
    },
  ) {
    if (
      !input.name.trim() ||
      input.name.length > 200 ||
      !['person', 'organization'].includes(input.rightsHolder.kind) ||
      !input.rightsHolder.name.trim() ||
      input.rightsHolder.name.length > 300
    )
      throw new IdentityError(422, 'PROJECT_INVALID');
    return await this.run(actor, (client) => this.createIn(client, actor, input));
  }
  private async createIn(
    client: PoolClient,
    actor: Actor,
    input: {
      name: string;
      approverUserId: string;
      rightsHolder: { kind: 'person' | 'organization'; name: string };
    },
  ) {
    await this.identity.requireAdministrator(actor, client);
    const id = randomUUID();
    const approver = await this.membership(client, actor, id, input.approverUserId);
    await client.query(
      'INSERT INTO projects(id,organization_id,name,rights_holder_kind,rights_holder_name,approver_membership_id) VALUES($1,$2,$3,$4,$5,$6)',
      [
        id,
        actor.organizationId,
        input.name.trim(),
        input.rightsHolder.kind,
        input.rightsHolder.name.trim(),
        approver,
      ],
    );
    await this.membership(client, actor, id, actor.userId);
    for (const action of ['projects.read', 'projects.manage', 'access.manage'] as const)
      await this.grant(client, actor, id, actor.userId, action);
    for (const action of ['projects.read', 'works.read', 'works.approve'] as const)
      await this.grant(client, actor, id, input.approverUserId, action);
    await client.query(
      'INSERT INTO project_approver_history(id,organization_id,project_id,to_membership_id,actor_id,reason) VALUES($1,$2,$3,$4,$5,$6)',
      [randomUUID(), actor.organizationId, id, approver, actor.userId, 'Initial assignment'],
    );
    return { id, version: 1 };
  }
  async list(actor: Actor) {
    return await this.run(actor, async (client) => {
      const rows = (
        await client.query<Project>(
          'SELECT * FROM projects WHERE organization_id=$1 ORDER BY created_at DESC,id LIMIT 1000',
          [actor.organizationId],
        )
      ).rows;
      const result: Project[] = [];
      for (const row of rows)
        try {
          await this.access.require(client, this.principal(actor), 'projects.read', {
            organizationId: actor.organizationId,
            projectId: row.id,
          });
          result.push(row);
        } catch (error) {
          if (!(error instanceof IdentityError && error.code === 'ACCESS_DENIED')) throw error;
        }
      return { items: result };
    });
  }
  async get(actor: Actor, id: string) {
    return await this.run(actor, async (client) => {
      const project = await this.load(client, actor, id, 'projects.read');
      const members = (
        await client.query(
          'SELECT m.id,m.user_id,m.state,u.email FROM project_memberships m JOIN users u ON u.id=m.user_id AND u.organization_id=m.organization_id WHERE m.organization_id=$1 AND m.project_id=$2 ORDER BY m.id',
          [actor.organizationId, id],
        )
      ).rows;
      const approver = (
        await client.query<{ state: string }>(
          "SELECT u.state FROM project_memberships m JOIN users u ON u.id=m.user_id AND u.organization_id=m.organization_id JOIN memberships c ON c.user_id=u.id AND c.organization_id=u.organization_id WHERE m.id=$1 AND c.state='active'",
          [project.approver_membership_id],
        )
      ).rows[0];
      return {
        ...project,
        canManage: allowed(
          this.principal(actor),
          'projects.manage',
          { organizationId: actor.organizationId, projectId: id },
          await this.access.grants(client, this.principal(actor)),
          new Date(),
        ),
        members,
        approvalsPaused: !approver || approver.state !== 'active' || project.status !== 'active',
      };
    });
  }
  async replaceApprover(
    actor: Actor,
    id: string,
    userId: string,
    expectedVersion: number,
    reason: string,
  ) {
    return await this.run(actor, async (client) => {
      if (!reason.trim() || reason.length > 1000) throw new IdentityError(422, 'REASON_REQUIRED');
      const project = await this.load(client, actor, id, 'projects.manage', true);
      await this.identity.requireRecentMfa(actor, client);
      if (project.version !== expectedVersion)
        throw new IdentityError(409, 'PROJECT_VERSION_CONFLICT');
      if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      const next = await this.membership(client, actor, id, userId);
      if (next === project.approver_membership_id)
        throw new IdentityError(409, 'APPROVER_UNCHANGED');
      await client.query(
        'UPDATE projects SET approver_membership_id=$2,version=version+1 WHERE id=$1',
        [id, next],
      );
      await client.query(
        'INSERT INTO project_approver_history(id,organization_id,project_id,from_membership_id,to_membership_id,actor_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          randomUUID(),
          actor.organizationId,
          id,
          project.approver_membership_id,
          next,
          actor.userId,
          reason.trim(),
        ],
      );
      for (const action of ['projects.read', 'works.read', 'works.approve'] as const)
        await this.grant(client, actor, id, userId, action);
      return { version: project.version + 1 };
    });
  }
  async addMember(actor: Actor, id: string, userId: string, expectedVersion?: number) {
    return await this.run(actor, async (client) => {
      const project = await this.load(client, actor, id, 'projects.manage', true);
      if (expectedVersion !== undefined && project.version !== expectedVersion)
        throw new IdentityError(409, 'PROJECT_VERSION_CONFLICT');
      if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      await this.identity.requireRecentMfa(actor, client);
      const memberId = await this.membership(client, actor, id, userId);
      await client.query('UPDATE projects SET version=version+1 WHERE id=$1', [id]);
      return { id: memberId, version: project.version + 1 };
    });
  }
  async revokeMember(actor: Actor, id: string, userId: string, expectedVersion?: number) {
    return await this.run(actor, async (client) => {
      const project = await this.load(client, actor, id, 'projects.manage', true);
      if (expectedVersion !== undefined && project.version !== expectedVersion)
        throw new IdentityError(409, 'PROJECT_VERSION_CONFLICT');
      if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      await this.identity.requireRecentMfa(actor, client);
      const member = (
        await client.query<{ id: string }>(
          'SELECT id FROM project_memberships WHERE project_id=$1 AND user_id=$2',
          [id, userId],
        )
      ).rows[0];
      if (!member) throw new IdentityError(404, 'MEMBER_NOT_FOUND');
      if (member.id === project.approver_membership_id)
        throw new IdentityError(409, 'TRANSFER_APPROVER_FIRST');
      await client.query("UPDATE project_memberships SET state='revoked' WHERE id=$1", [member.id]);
      await client.query(
        "DELETE FROM access_grants WHERE organization_id=$1 AND project_id=$2 AND principal_kind='user' AND principal_id=$3",
        [actor.organizationId, id, userId],
      );
      await client.query('UPDATE projects SET version=version+1 WHERE id=$1', [id]);
      return { version: project.version + 1 };
    });
  }
  async requireApprover(client: PoolClient, actor: Actor, id: string): Promise<void> {
    const project = await this.load(client, actor, id, 'works.approve', true);
    const result = await client.query(
      "SELECT 1 FROM project_memberships m JOIN users u ON u.id=m.user_id AND u.organization_id=m.organization_id JOIN memberships c ON c.user_id=u.id AND c.organization_id=u.organization_id WHERE m.id=$1 AND m.user_id=$2 AND m.state='active' AND u.state='active' AND c.state='active' AND u.security_version=$3 FOR SHARE OF u,c,m",
      [project.approver_membership_id, actor.userId, actor.securityVersion],
    );
    if (project.status !== 'active' || !result.rowCount)
      throw new IdentityError(403, 'APPROVER_REQUIRED_OR_PAUSED');
  }
  async update(
    actor: Actor,
    id: string,
    input: {
      name: string;
      rightsHolder: { kind: 'person' | 'organization'; name: string };
      expectedVersion: number;
    },
  ) {
    return await this.run(actor, async (client) => {
      const project = await this.load(client, actor, id, 'projects.manage', true);
      if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      await this.identity.requireRecentMfa(actor, client);
      if (project.version !== input.expectedVersion)
        throw new IdentityError(409, 'PROJECT_VERSION_CONFLICT');
      if (!input.name.trim() || !input.rightsHolder.name.trim())
        throw new IdentityError(422, 'PROJECT_INVALID');
      await client.query(
        'UPDATE projects SET name=$2,rights_holder_kind=$3,rights_holder_name=$4,version=version+1 WHERE id=$1',
        [id, input.name.trim(), input.rightsHolder.kind, input.rightsHolder.name.trim()],
      );
      return { version: project.version + 1 };
    });
  }
  async lifecycle(
    actor: Actor,
    id: string,
    action: 'archive' | 'restore' | 'delete-request' | 'cancel-delete',
    expectedVersion: number,
  ) {
    return await this.run(actor, async (client) => {
      const project = await this.load(client, actor, id, 'projects.manage', true);
      await this.identity.requireRecentMfa(actor, client);
      if (project.version !== expectedVersion)
        throw new IdentityError(409, 'PROJECT_VERSION_CONFLICT');
      let status: string,
        previous: string | null = null;
      if (action === 'archive' && project.status === 'active') status = 'archived';
      else if (action === 'restore' && project.status === 'archived') status = 'active';
      else if (action === 'delete-request' && project.status !== 'deleting') {
        status = 'deleting';
        previous = project.status;
      } else if (
        action === 'cancel-delete' &&
        project.status === 'deleting' &&
        project.previous_status
      )
        status = project.previous_status;
      else throw new IdentityError(409, 'PROJECT_TRANSITION_INVALID');
      await client.query(
        'UPDATE projects SET status=$2,previous_status=$3,version=version+1 WHERE id=$1',
        [id, status, previous],
      );
      return { status, version: project.version + 1 };
    });
  }
  async duplicate(actor: Actor, id: string, name: string, approverUserId: string) {
    if (!name.trim() || name.length > 200) throw new IdentityError(422, 'PROJECT_INVALID');
    return await this.run(actor, async (client) => {
      const source = await this.load(client, actor, id, 'projects.read', true);
      if (source.status === 'deleting') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      const result = await this.createIn(client, actor, {
        name,
        approverUserId,
        rightsHolder: { kind: source.rights_holder_kind, name: source.rights_holder_name },
      });
      const nodes = (
        await client.query<{
          id: string;
          parent_id: string | null;
          kind: string;
          name: string;
          position: number;
        }>(
          'WITH RECURSIVE tree AS (SELECT n.*,0 AS depth FROM project_structure_nodes n WHERE project_id=$1 AND parent_id IS NULL UNION ALL SELECT n.*,t.depth+1 FROM project_structure_nodes n JOIN tree t ON n.parent_id=t.id WHERE n.project_id=$1) SELECT * FROM tree ORDER BY depth,position,id',
          [id],
        )
      ).rows;
      const ids = new Map(nodes.map((node) => [node.id, randomUUID()]));
      for (const node of nodes)
        await client.query(
          'INSERT INTO project_structure_nodes(id,organization_id,project_id,parent_id,kind,name,position) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            ids.get(node.id),
            actor.organizationId,
            result.id,
            node.parent_id ? ids.get(node.parent_id) : null,
            node.kind,
            node.name,
            node.position,
          ],
        );
      // Duplicate only work containers; no revisions, text, assets, licenses, grants or credentials.
      const works = (
        await client.query<{ title: string }>(
          'SELECT title FROM works WHERE project_id=$1 ORDER BY id',
          [id],
        )
      ).rows;
      for (const work of works) {
        const workId = randomUUID();
        await client.query(
          'INSERT INTO works(id,organization_id,project_id,title) VALUES($1,$2,$3,$4)',
          [workId, actor.organizationId, result.id, work.title],
        );
        await client.query(
          "INSERT INTO work_branches(id,organization_id,project_id,work_id,name) VALUES($1,$2,$3,$4,'main')",
          [randomUUID(), actor.organizationId, result.id, workId],
        );
      }
      return result;
    });
  }
}
