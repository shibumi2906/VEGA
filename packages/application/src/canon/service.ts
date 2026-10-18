import { randomUUID } from 'node:crypto';
import { entityKinds, validateFact, type EntityKind, type FactInput } from '@vega/domain';
import { canonVersions } from '@vega/persistence';
import { Projects } from '../projects/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class Canon {
  constructor(readonly projects: Projects) {}
  async branch(actor: Actor, projectId: string, name: string) {
    if (!name.trim() || name.length > 100) throw new IdentityError(422, 'BRANCH_INVALID');
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.write', true);
      const id = randomUUID();
      await c.query(
        'INSERT INTO canon_branches(id,organization_id,project_id,name) VALUES($1,$2,$3,$4)',
        [id, actor.organizationId, projectId, name.trim()],
      );
      return { id };
    });
  }
  async view(actor: Actor, projectId: string, branchId?: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const branches = (
        await c.query<{ id: string; name: string }>(
          'SELECT id,name FROM canon_branches WHERE organization_id=$1 AND project_id=$2 ORDER BY name,id LIMIT 100',
          [actor.organizationId, projectId],
        )
      ).rows;
      const selected = branchId ?? branches[0]?.id;
      if (selected && !branches.some((b) => b.id === selected))
        throw new IdentityError(404, 'CANON_BRANCH_NOT_FOUND');
      return {
        branches,
        branchId: selected ?? null,
        ...(selected
          ? await canonVersions(c, actor.organizationId, projectId, selected)
          : { entities: [], facts: [] }),
      };
    });
  }
  async entity(
    actor: Actor,
    projectId: string,
    input: {
      branchId: string;
      kind: EntityKind;
      label: string;
      data?: Record<string, unknown>;
      entityId?: string;
      expectedVersion?: number;
    },
  ) {
    if (!entityKinds.includes(input.kind) || !input.label?.trim() || input.label.length > 200)
      throw new IdentityError(422, 'ENTITY_INVALID');
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.write', true);
      const id = input.entityId ?? randomUUID();
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,45))', [id]);
      if (!input.entityId)
        await c.query(
          'INSERT INTO canon_entities(id,organization_id,project_id,kind) VALUES($1,$2,$3,$4)',
          [id, actor.organizationId, projectId, input.kind],
        );
      else {
        const stable = (
          await c.query<{ kind: string }>(
            'SELECT kind FROM canon_entities WHERE id=$1 AND organization_id=$2 AND project_id=$3',
            [id, actor.organizationId, projectId],
          )
        ).rows[0];
        if (!stable || stable.kind !== input.kind)
          throw new IdentityError(422, 'ENTITY_SCOPE_OR_KIND_INVALID');
      }
      const previous = Number(
        (
          await c.query(
            'SELECT coalesce(max(version),0) AS n FROM canon_entity_versions WHERE entity_id=$1 AND branch_id=$2',
            [id, input.branchId],
          )
        ).rows[0].n,
      );
      if (input.entityId && previous !== input.expectedVersion)
        throw new IdentityError(412, 'ENTITY_VERSION_CONFLICT');
      const versionId = randomUUID(),
        version = previous + 1;
      await c.query(
        'INSERT INTO canon_entity_versions(id,organization_id,project_id,branch_id,entity_id,version,label,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          versionId,
          actor.organizationId,
          projectId,
          input.branchId,
          id,
          version,
          input.label,
          JSON.stringify(input.data ?? {}),
        ],
      );
      return { id, versionId, version };
    });
  }
  async fact(actor: Actor, projectId: string, input: FactInput) {
    try {
      validateFact(input);
    } catch {
      throw new IdentityError(422, 'FACT_INVALID');
    }
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.write', true);
      const id = input.factId ?? randomUUID();
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,45))', [id]);
      if (!input.factId)
        await c.query(
          'INSERT INTO canon_facts(id,organization_id,project_id,branch_id) VALUES($1,$2,$3,$4)',
          [id, actor.organizationId, projectId, input.branchId],
        );
      const previous = Number(
        (
          await c.query(
            'SELECT coalesce(max(version),0) AS n FROM canon_fact_versions WHERE fact_id=$1 AND branch_id=$2',
            [id, input.branchId],
          )
        ).rows[0].n,
      );
      if (input.factId && previous !== input.expectedVersion)
        throw new IdentityError(412, 'FACT_VERSION_CONFLICT');
      const versionId = randomUUID(),
        version = previous + 1;
      await c.query(
        'INSERT INTO canon_fact_versions(id,organization_id,project_id,branch_id,fact_id,version,subject_version_id,predicate,value,object_version_id,story_time) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [
          versionId,
          actor.organizationId,
          projectId,
          input.branchId,
          id,
          version,
          input.subjectVersionId,
          input.predicate,
          JSON.stringify(input.value),
          input.value.type === 'entity' ? input.value.value : null,
          JSON.stringify(input.time),
        ],
      );
      for (const [index, source] of input.sources.entries()) {
        if (source.kind === 'user' && source.id !== actor.userId)
          throw new IdentityError(422, 'FACT_SOURCE_USER_INVALID');
        await c.query(
          'INSERT INTO canon_fact_sources(organization_id,project_id,branch_id,fact_version_id,ordinal,kind,seed_id,assumption_version_id,work_id,revision_id,user_id,locator) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
          [
            actor.organizationId,
            projectId,
            input.branchId,
            versionId,
            index,
            source.kind,
            source.kind === 'seed' ? source.id : null,
            source.kind === 'assumption' ? source.id : null,
            source.workId ?? null,
            source.kind === 'revision' ? source.id : null,
            source.kind === 'user' ? source.id : null,
            source.locator ?? '',
          ],
        );
      }
      return { id, versionId, version };
    });
  }
  async version(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      for (const table of [
        'canon_entity_versions',
        'canon_fact_versions',
        'canon_event_versions',
      ]) {
        const row = (
          await c.query(
            'SELECT * FROM ' + table + ' WHERE organization_id=$1 AND project_id=$2 AND id=$3',
            [actor.organizationId, projectId, id],
          )
        ).rows[0];
        if (row)
          return {
            type: table,
            version: row,
            ...(table === 'canon_fact_versions'
              ? {
                  sources: (
                    await c.query(
                      'SELECT * FROM canon_fact_sources WHERE fact_version_id=$1 ORDER BY ordinal',
                      [id],
                    )
                  ).rows,
                }
              : {}),
          };
      }
      throw new IdentityError(404, 'CANON_VERSION_NOT_FOUND');
    });
  }
  async page(
    actor: Actor,
    projectId: string,
    branchId: string,
    kind: 'relations' | 'events',
    cursor?: string,
  ) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const branch = await c.query(
        'SELECT 1 FROM canon_branches WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [actor.organizationId, projectId, branchId],
      );
      if (!branch.rowCount) throw new IdentityError(404, 'CANON_BRANCH_NOT_FOUND');
      const rows =
        kind === 'relations'
          ? (
              await c.query(
                `WITH latest AS (SELECT DISTINCT ON(f.fact_id) f.* FROM canon_fact_versions f WHERE f.organization_id=$1 AND f.project_id=$2 AND f.branch_id=$3 ORDER BY f.fact_id,f.version DESC) SELECT v.*,s.label AS subject_label,o.label AS object_label FROM latest v JOIN canon_entity_versions s ON s.id=v.subject_version_id JOIN canon_entity_versions o ON o.id=v.object_version_id WHERE ($4::uuid IS NULL OR v.id>$4) ORDER BY v.id LIMIT 51`,
                [actor.organizationId, projectId, branchId, cursor ?? null],
              )
            ).rows
          : (
              await c.query(
                `WITH latest AS (SELECT DISTINCT ON(event_id) * FROM canon_event_versions WHERE organization_id=$1 AND project_id=$2 AND branch_id=$3 ORDER BY event_id,version DESC) SELECT * FROM latest WHERE ($4::uuid IS NULL OR id>$4) ORDER BY id LIMIT 51`,
                [actor.organizationId, projectId, branchId, cursor ?? null],
              )
            ).rows;
      const more = rows.length > 50;
      const items = rows.slice(0, 50);
      return { items, nextCursor: more ? items.at(-1)!.id : null };
    });
  }
}
