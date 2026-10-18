import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  continuityIssues,
  validateFact,
  type StoryTime,
  type TimelineEvent,
  type Knowledge,
  type ContinuityFact,
} from '@vega/domain';
import { canonVersions, type PoolClient } from '@vega/persistence';
import { Canon } from './service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export interface EventInput {
  branchId: string;
  label: string;
  kind: 'event' | 'birth' | 'appearance';
  time: StoryTime;
  entityVersionId?: string;
  expectedAge?: number;
  eventId?: string;
  expectedVersion?: number;
  scene?: { workId: string; revisionId: string; nodeId: string };
}
export class Continuity {
  constructor(readonly canon: Canon) {}
  async read(c: PoolClient, actor: Actor, projectId: string, branchId: string) {
    const data = await canonVersions(c, actor.organizationId, projectId, branchId);
    const events = (
      await c.query<TimelineEvent>(
        'SELECT DISTINCT ON (v.event_id) v.*,e.entity_id FROM canon_event_versions v LEFT JOIN canon_entity_versions e ON e.id=v.entity_version_id WHERE v.organization_id=$1 AND v.project_id=$2 AND v.branch_id=$3 ORDER BY v.event_id,v.version DESC LIMIT 1000',
        [actor.organizationId, projectId, branchId],
      )
    ).rows;
    const knowledge = (
      await c.query<Knowledge>(
        'SELECT k.*,e.entity_id,f.fact_id FROM canon_knowledge k JOIN canon_entity_versions e ON e.id=k.character_version_id JOIN canon_fact_versions f ON f.id=k.fact_version_id WHERE k.organization_id=$1 AND k.project_id=$2 AND k.branch_id=$3 ORDER BY k.id LIMIT 1000',
        [actor.organizationId, projectId, branchId],
      )
    ).rows;
    return { ...data, events, knowledge };
  }
  async event(actor: Actor, projectId: string, input: EventInput) {
    try {
      validateFact({
        branchId: input.branchId,
        subjectVersionId: input.entityVersionId ?? '',
        predicate: 'event',
        value: { type: 'string', value: input.label },
        time: input.time,
        sources: [{ kind: 'user', id: actor.userId }],
      });
    } catch {
      throw new IdentityError(422, 'EVENT_INVALID');
    }
    if (
      !input.label.trim() ||
      input.label.length > 200 ||
      !['event', 'birth', 'appearance'].includes(input.kind) ||
      (input.kind !== 'event' && !input.entityVersionId) ||
      (input.expectedAge !== undefined &&
        (!Number.isFinite(input.expectedAge) || input.expectedAge < 0))
    )
      throw new IdentityError(422, 'EVENT_INVALID');
    return this.canon.projects.run(actor, async (c) => {
      await this.canon.projects.load(c, actor, projectId, 'works.write', true);
      const id = input.eventId ?? randomUUID();
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,46))', [id]);
      if (!input.eventId)
        await c.query(
          'INSERT INTO canon_events(id,organization_id,project_id,branch_id) VALUES($1,$2,$3,$4)',
          [id, actor.organizationId, projectId, input.branchId],
        );
      const version = Number(
        (
          await c.query(
            'SELECT coalesce(max(version),0) AS n FROM canon_event_versions WHERE event_id=$1',
            [id],
          )
        ).rows[0].n,
      );
      if (input.eventId && input.expectedVersion !== version)
        throw new IdentityError(412, 'EVENT_VERSION_CONFLICT');
      const versionId = randomUUID();
      await c.query(
        'INSERT INTO canon_event_versions(id,organization_id,project_id,branch_id,event_id,version,label,kind,entity_version_id,story_time,expected_age,work_id,revision_id,node_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
        [
          versionId,
          actor.organizationId,
          projectId,
          input.branchId,
          id,
          version + 1,
          input.label,
          input.kind,
          input.entityVersionId ?? null,
          JSON.stringify(input.time),
          input.expectedAge ?? null,
          input.scene?.workId ?? null,
          input.scene?.revisionId ?? null,
          input.scene?.nodeId ?? null,
        ],
      );
      return { id, versionId, version: version + 1 };
    });
  }
  async knowledge(
    actor: Actor,
    projectId: string,
    input: {
      branchId: string;
      characterVersionId: string;
      factVersionId: string;
      eventId: string;
      kind: 'learned' | 'used';
    },
  ) {
    if (!['learned', 'used'].includes(input.kind))
      throw new IdentityError(422, 'KNOWLEDGE_INVALID');
    return this.canon.projects.run(actor, async (c) => {
      await this.canon.projects.load(c, actor, projectId, 'works.write', true);
      const character = await c.query(
        "SELECT e.kind FROM canon_entity_versions v JOIN canon_entities e ON e.id=v.entity_id WHERE v.id=$1 AND v.branch_id=$2 AND v.project_id=$3 AND e.kind='character'",
        [input.characterVersionId, input.branchId, projectId],
      );
      if (!character.rowCount) throw new IdentityError(422, 'CHARACTER_REQUIRED');
      const id = randomUUID();
      await c.query(
        'INSERT INTO canon_knowledge(id,organization_id,project_id,branch_id,character_version_id,fact_version_id,event_id,kind) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          actor.organizationId,
          projectId,
          input.branchId,
          input.characterVersionId,
          input.factVersionId,
          input.eventId,
          input.kind,
        ],
      );
      return { id };
    });
  }
  async check(actor: Actor, projectId: string, branchId: string) {
    return this.canon.projects.run(actor, async (c) => {
      await this.canon.projects.load(c, actor, projectId, 'works.read');
      const data = await this.read(c, actor, projectId, branchId);
      const issues = continuityIssues(data.facts as ContinuityFact[], data.events, data.knowledge);
      const id = randomUUID(),
        hash = contentHash(canonicalJson(data));
      await c.query(
        'INSERT INTO canon_checks(id,organization_id,project_id,branch_id,input_hash,issues) VALUES($1,$2,$3,$4,$5,$6)',
        [id, actor.organizationId, projectId, branchId, hash, JSON.stringify(issues)],
      );
      return { id, hash, issues, truncated: issues.length >= 200, ...data };
    });
  }
  async compare(actor: Actor, projectId: string, left: string, right: string) {
    const a = await this.canon.view(actor, projectId, left),
      b = await this.canon.view(actor, projectId, right);
    return {
      left: a,
      right: b,
      different:
        canonicalJson(
          a.facts
            .map((f) =>
              canonicalJson({
                subject: f.subject_entity_id,
                predicate: f.predicate,
                value: f.value,
                time: f.story_time,
              }),
            )
            .sort(),
        ) !==
        canonicalJson(
          b.facts
            .map((f) =>
              canonicalJson({
                subject: f.subject_entity_id,
                predicate: f.predicate,
                value: f.value,
                time: f.story_time,
              }),
            )
            .sort(),
        ),
    };
  }
}
