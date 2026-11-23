import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  memoryConflicts,
  serialPosition,
  serialRules,
  serialRulesVersion,
  validateMemory,
  creativeFormats,
  type CreativeInput,
  type CreativeContext,
  type MemoryEntry,
  type MemoryPayload,
  type CreativeGenerationInput,
} from '@vega/domain';
import type { PoolClient, WorkScope } from '@vega/persistence';
import type { Works } from '../../works/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';

export class CreativeMemory {
  constructor(readonly works: Works) {}
  async assertContext(
    c: PoolClient,
    actor: Actor,
    scope: WorkScope,
    requestId: string,
    revisionId: string,
  ) {
    const source = (
      await c.query<{ input: CreativeInput; generation_input: CreativeGenerationInput | null }>(
        'SELECT input,generation_input FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND id=$3 AND artifact_refs @> $4::jsonb',
        [
          actor.organizationId,
          scope.projectId,
          requestId,
          JSON.stringify([{ workId: scope.workId }]),
        ],
      )
    ).rows[0];
    if (!source) throw new IdentityError(404, 'CREATIVE_REQUEST_NOT_FOUND');
    const revision = await this.works.read(c, scope, revisionId);
    const contextId = revision.nodes.find((n) => n.kind === 'root')?.data.contextRequestId;
    const latest = (
      await c.query<{ input: CreativeInput; generation_input: CreativeGenerationInput }>(
        "SELECT r.input,r.generation_input FROM creative_refinements f JOIN creative_requests r ON r.id=f.id WHERE f.organization_id=$1 AND f.project_id=$2 AND f.request_id=$3 AND f.work_id=$4 AND f.state='accepted' AND (f.id=$5::uuid OR ($5::uuid IS NULL AND f.result_revision=$6)) LIMIT 1",
        [
          actor.organizationId,
          scope.projectId,
          requestId,
          scope.workId,
          typeof contextId === 'string' ? contextId : null,
          revisionId,
        ],
      )
    ).rows[0];
    const effective = latest ?? source;
    const saved = effective.generation_input?.context;
    if (!saved) return;
    const facts = (await this.context(c, actor, scope.projectId, effective.input)).entries.filter(
      (e) => e.payload.kind !== 'lesson',
    );
    if (
      canonicalJson(facts) ===
      canonicalJson(saved.entries.filter((e) => e.payload.kind !== 'lesson'))
    )
      return;
    if (
      !(
        await c.query(
          'SELECT 1 FROM creative_context_reviews WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND revision_id=$4 AND context_hash=$5',
          [
            actor.organizationId,
            scope.projectId,
            scope.workId,
            revisionId,
            contentHash(canonicalJson(facts)),
          ],
        )
      ).rowCount
    )
      throw new IdentityError(409, 'CREATIVE_CONTEXT_STALE');
  }
  async series(actor: Actor, projectId: string, name?: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(
        c,
        actor,
        projectId,
        name === undefined ? 'works.read' : 'works.write',
      );
      if (name !== undefined) {
        if (!name.trim() || name.length > 200) throw new IdentityError(422, 'SERIES_NAME_INVALID');
        await this.works.projects.loadActive(c, actor, projectId, 'works.write');
        await c.query(
          'INSERT INTO creative_series(id,organization_id,project_id,name) VALUES($1,$2,$3,$4)',
          [randomUUID(), actor.organizationId, projectId, name.trim()],
        );
      }
      return (
        await c.query(
          'SELECT id,name FROM creative_series WHERE organization_id=$1 AND project_id=$2 ORDER BY name,id',
          [actor.organizationId, projectId],
        )
      ).rows;
    });
  }
  async validateTask(c: PoolClient, actor: Actor, projectId: string, input: CreativeInput) {
    if (!input.serial) return;
    if (
      !(
        await c.query(
          'SELECT 1 FROM creative_series WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, input.serial.seriesId],
        )
      ).rowCount
    )
      throw new IdentityError(404, 'SERIES_NOT_FOUND');
  }
  async entries(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    activeOnly = false,
  ): Promise<MemoryEntry[]> {
    const rows = (
      await c.query<MemoryEntry>(
        'SELECT id,version,status,payload FROM creative_memory WHERE organization_id=$1 AND project_id=$2' +
          (activeOnly ? " AND status='active'" : '') +
          ' ORDER BY updated_at DESC,id LIMIT 501',
        [actor.organizationId, projectId],
      )
    ).rows;
    if (rows.length > 500 && activeOnly)
      throw new IdentityError(422, 'MEMORY_CAPACITY_REQUIRES_INDEX');
    for (const e of rows.slice(0, 500)) {
      const p = e.payload;
      const sourceProject = p.source.projectId ?? projectId;
      const source = (
        await c.query<{ branch_id: string; approved_revision_id: string | null }>(
          'SELECT r.branch_id,w.approved_revision_id FROM work_revisions r JOIN works w ON w.organization_id=r.organization_id AND w.project_id=r.project_id AND w.id=r.work_id WHERE r.organization_id=$1 AND r.project_id=$2 AND r.work_id=$3 AND r.id=$4',
          [actor.organizationId, sourceProject, p.source.workId, p.source.revisionId],
        )
      ).rows[0];
      if (!source) {
        e.stale = true;
        continue;
      }
      await this.works.authorize(c, actor, {
        organizationId: actor.organizationId,
        projectId: sourceProject,
        workId: p.source.workId,
        branchId: source.branch_id,
      });
      e.stale = p.kind !== 'lesson' && source.approved_revision_id !== p.source.revisionId;
    }
    return rows.slice(0, 500);
  }
  list(actor: Actor, projectId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.read');
      return {
        entries: await this.entries(c, actor, projectId),
        rules: serialRules,
        rulesVersion: serialRulesVersion,
      };
    });
  }
  history(actor: Actor, projectId: string, memoryId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.read');
      const rows = (
        await c.query<{
          version: number;
          status: MemoryEntry['status'];
          payload: MemoryPayload;
          created_at: string;
        }>(
          'SELECT version,status,payload,created_at FROM creative_memory_history WHERE organization_id=$1 AND project_id=$2 AND memory_id=$3 ORDER BY version DESC LIMIT 100',
          [actor.organizationId, projectId, memoryId],
        )
      ).rows;
      if (!rows.length) throw new IdentityError(404, 'MEMORY_NOT_FOUND');
      for (const row of rows) await this.source(c, actor, projectId, row.payload, false);
      return rows;
    });
  }
  async suggest(actor: Actor, projectId: string, requestId: string, workId: string) {
    const candidates = await this.works.projects.run(actor, async (c) => {
      await this.works.projects.loadActive(c, actor, projectId, 'works.write');
      const row = (
        await c.query<{
          input: CreativeInput;
          artifact_refs: { workId: string; branchId: string; format: MemoryPayload['format'] }[];
        }>(
          "SELECT input,artifact_refs FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND id=$3 AND state='completed'",
          [actor.organizationId, projectId, requestId],
        )
      ).rows[0];
      const ref = row?.artifact_refs.find((a) => a.workId === workId);
      if (!row || !ref || !row.input.serial)
        throw new IdentityError(404, 'SERIAL_ARTIFACT_NOT_FOUND');
      const scope = {
        organizationId: actor.organizationId,
        projectId,
        workId,
        branchId: ref.branchId,
      };
      await this.works.authorize(c, actor, scope);
      const work = await this.works.lockWork(c, scope);
      if (!work.approved_revision_id)
        throw new IdentityError(409, 'MEMORY_APPROVED_SOURCE_REQUIRED');
      const revision = await this.works.read(c, scope, work.approved_revision_id);
      return revision.nodes
        .filter((n) => n.text)
        .flatMap((n) =>
          n
            .text!.split(/\n\n+/)
            .filter((t) => t.trim() && !t.startsWith('#'))
            .slice(0, 12)
            .map((text, i): MemoryPayload => ({
              kind: 'event',
              subject: `Серия ${row.input.serial!.season}.${row.input.serial!.episode}`,
              predicate: `Фрагмент ${i + 1}`,
              value: text.slice(0, 2000),
              reason:
                'Извлечено из утверждённого текста. Проверьте смысл, время, персонажей и тип записи перед подтверждением.',
              time: row.input.serial!.storyTime,
              mode: 'fact',
              series: row.input.serial!,
              ...(ref.format ? { format: ref.format } : {}),
              source: { workId, revisionId: revision.id, nodeId: n.id, quote: text.slice(0, 2000) },
            })),
        );
    });
    const result = [];
    for (const payload of candidates)
      result.push(await this.save(actor, projectId, { status: 'proposed', payload }));
    return result;
  }
  async source(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    p: MemoryPayload,
    requireApproval = true,
  ) {
    const sourceProject = p.source.projectId ?? projectId;
    if (sourceProject !== projectId) {
      if (p.kind !== 'lesson') throw new IdentityError(422, 'MEMORY_SOURCE_PROJECT_INVALID');
      await this.works.projects.load(c, actor, sourceProject, 'works.read');
    }
    const revision = (
      await c.query<{ branch_id: string; approved_revision_id: string | null }>(
        'SELECT r.branch_id,w.approved_revision_id FROM work_revisions r JOIN works w ON w.organization_id=r.organization_id AND w.project_id=r.project_id AND w.id=r.work_id WHERE r.organization_id=$1 AND r.project_id=$2 AND r.work_id=$3 AND r.id=$4',
        [actor.organizationId, sourceProject, p.source.workId, p.source.revisionId],
      )
    ).rows[0];
    if (!revision) throw new IdentityError(404, 'REVISION_NOT_FOUND');
    const scope = {
      organizationId: actor.organizationId,
      projectId: sourceProject,
      workId: p.source.workId,
      branchId: revision.branch_id,
    };
    await this.works.authorize(c, actor, scope);
    const source = await this.works.read(c, scope, p.source.revisionId);
    const node = source.nodes.find((n) => n.id === p.source.nodeId);
    if (!node?.text?.includes(p.source.quote))
      throw new IdentityError(422, 'MEMORY_SOURCE_QUOTE_INVALID');
    if (p.kind !== 'lesson' && requireApproval) {
      if (revision.approved_revision_id !== p.source.revisionId)
        throw new IdentityError(409, 'MEMORY_APPROVED_SOURCE_REQUIRED');
      if (!p.series) throw new IdentityError(422, 'MEMORY_SERIES_REQUIRED');
      const linked = (
        await c.query<{ input: CreativeInput }>(
          "SELECT input FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND state='completed' AND artifact_refs @> $3::jsonb LIMIT 1",
          [actor.organizationId, projectId, JSON.stringify([{ workId: p.source.workId }])],
        )
      ).rows[0];
      if (!linked?.input.serial || canonicalJson(linked.input.serial) !== canonicalJson(p.series))
        throw new IdentityError(409, 'MEMORY_EPISODE_SOURCE_MISMATCH');
    }
    if (p.series)
      await this.validateTask(c, actor, projectId, { serial: p.series } as CreativeInput);
    if (p.format && !creativeFormats.some((f) => f.id === p.format))
      throw new IdentityError(422, 'MEMORY_INVALID');
    return source;
  }
  save(
    actor: Actor,
    projectId: string,
    input: {
      id?: string;
      expectedVersion?: number;
      status: MemoryEntry['status'];
      payload: MemoryPayload;
      overrideReason?: string;
    },
  ) {
    try {
      validateMemory(input.payload);
    } catch {
      throw new IdentityError(422, 'MEMORY_INVALID');
    }
    if (!['proposed', 'active', 'rejected', 'disabled'].includes(input.status))
      throw new IdentityError(422, 'MEMORY_INVALID');
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.loadActive(c, actor, projectId, 'works.write');
      if (
        input.payload.scope === 'company' &&
        (actor.role !== 'admin' || input.payload.kind !== 'lesson')
      )
        throw new IdentityError(403, 'MEMORY_COMPANY_ADMIN_REQUIRED');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,98))', [projectId]);
      await this.source(
        c,
        actor,
        projectId,
        input.payload,
        input.status === 'active' || input.status === 'proposed',
      );
      if (!input.id) {
        const duplicate = (
          await c.query<{ id: string; version: number }>(
            'SELECT id,version FROM creative_memory WHERE organization_id=$1 AND project_id=$2 AND payload=$3::jsonb',
            [actor.organizationId, projectId, JSON.stringify(input.payload)],
          )
        ).rows[0];
        if (duplicate) return duplicate;
      }
      if (input.status === 'active') {
        if (input.payload.kind !== 'lesson')
          await this.works.projects.requireApprover(c, actor, projectId);
        const conflicts = memoryConflicts(
          (await this.entries(c, actor, projectId, true)).filter((e) => e.id !== input.id),
          input.payload,
        );
        if (conflicts.length && !input.overrideReason?.trim())
          throw new IdentityError(409, 'MEMORY_CONFLICT_REQUIRES_DECISION');
        // A retcon disables conflicting records explicitly, preserving their history.
        for (const conflict of conflicts) {
          await c.query(
            "UPDATE creative_memory SET status='disabled',version=version+1,payload=$2,updated_at=now() WHERE id=$1",
            [conflict.id, JSON.stringify({ ...conflict.payload, reason: input.overrideReason })],
          );
          await c.query(
            "INSERT INTO creative_memory_history(organization_id,project_id,memory_id,version,status,payload,actor_id) VALUES($1,$2,$3,$4,'disabled',$5,$6)",
            [
              actor.organizationId,
              projectId,
              conflict.id,
              conflict.version + 1,
              JSON.stringify({ ...conflict.payload, reason: input.overrideReason }),
              actor.userId,
            ],
          );
        }
      }
      const id = input.id ?? randomUUID();
      const old = (
        await c.query<{ version: number; payload: MemoryPayload }>(
          'SELECT version,payload FROM creative_memory WHERE organization_id=$1 AND project_id=$2 AND id=$3 FOR UPDATE',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (input.id && (!old || old.version !== input.expectedVersion))
        throw new IdentityError(409, 'MEMORY_VERSION_CONFLICT');
      if (old) {
        await this.source(c, actor, projectId, old.payload, false);
        if (old.payload.scope === 'company' && actor.role !== 'admin')
          throw new IdentityError(403, 'MEMORY_COMPANY_ADMIN_REQUIRED');
      }
      const version = (old?.version ?? 0) + 1;
      if (old)
        await c.query(
          'UPDATE creative_memory SET version=$4,status=$5,payload=$6,updated_at=now() WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [
            actor.organizationId,
            projectId,
            id,
            version,
            input.status,
            JSON.stringify(input.payload),
          ],
        );
      else
        await c.query(
          'INSERT INTO creative_memory(id,organization_id,project_id,status,payload,created_by) VALUES($1,$2,$3,$4,$5,$6)',
          [
            id,
            actor.organizationId,
            projectId,
            input.status,
            JSON.stringify(input.payload),
            actor.userId,
          ],
        );
      await c.query(
        'INSERT INTO creative_memory_history(organization_id,project_id,memory_id,version,status,payload,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          actor.organizationId,
          projectId,
          id,
          version,
          input.status,
          JSON.stringify(input.payload),
          actor.userId,
        ],
      );
      return { id, version };
    });
  }
  async context(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    input: CreativeInput,
  ): Promise<CreativeContext> {
    await this.validateTask(c, actor, projectId, input);
    const entries = await this.entries(c, actor, projectId, true);
    const eligible = entries.filter((e) => e.status === 'active' && !e.stale);
    if (input.serial) {
      const prior = (
        await c.query<{ input: CreativeInput; artifact_refs: { workId: string }[] }>(
          "SELECT input,artifact_refs FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND input->'serial'->>'seriesId'=$3 AND input->'serial'->>'branch'=$4 AND operation IS NULL AND state='completed'",
          [actor.organizationId, projectId, input.serial.seriesId, input.serial.branch],
        )
      ).rows.filter(
        (r) => r.input.serial && serialPosition(r.input.serial) < serialPosition(input.serial!),
      );
      if (
        input.serial.episode > 1 &&
        !prior.some(
          (r) =>
            r.input.serial!.season === input.serial!.season &&
            r.input.serial!.episode === input.serial!.episode - 1,
        )
      )
        throw new IdentityError(409, 'SERIAL_PREVIOUS_EPISODE_REQUIRED');
      if (
        input.serial.season > 1 &&
        !prior.some((r) => r.input.serial!.season === input.serial!.season - 1)
      )
        throw new IdentityError(409, 'SERIAL_PREVIOUS_SEASON_REQUIRED');
      for (const r of prior) {
        const represented = eligible.some(
          (e) =>
            e.payload.kind !== 'lesson' &&
            e.payload.series?.seriesId === input.serial!.seriesId &&
            e.payload.series.branch === input.serial!.branch &&
            serialPosition(e.payload.series) === serialPosition(r.input.serial!) &&
            r.artifact_refs.some((a) => a.workId === e.payload.source.workId),
        );
        if (!represented) throw new IdentityError(409, 'SERIAL_PREVIOUS_EPISODE_MEMORY_REQUIRED');
      }
    }
    const facts = input.serial
      ? eligible.filter(
          (e) =>
            e.payload.kind !== 'lesson' &&
            e.payload.series &&
            e.payload.series.seriesId === input.serial!.seriesId &&
            e.payload.series.branch === input.serial!.branch &&
            serialPosition(e.payload.series) < serialPosition(input.serial!) &&
            (e.payload.time <= input.serial!.storyTime ||
              (e.payload.kind === 'knowledge' && e.payload.subject.toLowerCase() === 'зритель')),
        )
      : [];
    // Latest state at the requested story time, retaining all event/thread records.
    const latest = new Map<string, MemoryEntry>();
    for (const e of facts.sort(
      (a, b) => a.payload.time - b.payload.time || a.id.localeCompare(b.id),
    )) {
      const key = ['state', 'knowledge'].includes(e.payload.kind)
        ? canonicalJson([e.payload.kind, e.payload.subject, e.payload.predicate, e.payload.mode])
        : e.id;
      latest.set(key, e);
    }
    const words = new Set(
      (input.topic + ' ' + input.style)
        .toLowerCase()
        .split(/[^\p{L}\p{N}_]+/u)
        .filter((word) => word.length > 1),
    );
    const lessons =
      input.useExperience === false
        ? []
        : eligible
            .filter(
              (e) =>
                e.payload.kind === 'lesson' &&
                (!e.payload.format || input.formats.includes(e.payload.format)) &&
                (!e.payload.series ||
                  (input.serial?.seriesId === e.payload.series.seriesId &&
                    input.serial?.branch === e.payload.series.branch)),
            )
            .map((e) => ({
              e,
              score: e.payload.value
                .toLowerCase()
                .split(/[^\p{L}\p{N}_]+/u)
                .filter(Boolean)
                .filter((w) => words.has(w)).length,
            }))
            .sort((a, b) => b.score - a.score || a.e.id.localeCompare(b.e.id))
            .slice(0, 12)
            .map((x) => x.e);
    const selected = [...latest.values()];
    if (JSON.stringify(selected).length > 24000)
      throw new IdentityError(422, 'SERIAL_CONTEXT_REQUIRES_REVIEW');
    let size = 0;
    for (const e of lessons) {
      size += JSON.stringify(e).length;
      if (size <= 12000) selected.push(e);
    }
    const data = {
      version: 1 as const,
      rulesVersion: serialRulesVersion,
      rules: input.serial ? serialRules : [],
      entries: selected,
    };
    return { ...data, hash: contentHash(canonicalJson(data)) };
  }
  shared(actor: Actor, projectId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.read');
      const rows = (
        await c.query<MemoryEntry & { project_id: string }>(
          "SELECT id,version,status,payload,project_id FROM creative_memory WHERE organization_id=$1 AND status='active' AND payload->>'scope'='company' AND payload->>'kind'='lesson' ORDER BY id LIMIT 100",
          [actor.organizationId],
        )
      ).rows;
      const result = [];
      for (const row of rows) {
        try {
          await this.works.projects.load(c, actor, row.project_id, 'works.read');
          await this.source(c, actor, row.project_id, row.payload);
          result.push(row);
        } catch (e) {
          if (e instanceof IdentityError && [403, 404].includes(e.status)) continue;
          throw e;
        }
      }
      return result;
    });
  }
  async importLesson(actor: Actor, projectId: string, sourceProjectId: string, memoryId: string) {
    const payload = await this.works.projects.run(actor, async (c) => {
      await this.works.projects.loadActive(c, actor, projectId, 'works.write');
      await this.works.projects.load(c, actor, sourceProjectId, 'works.read');
      const row = (
        await c.query<MemoryEntry>(
          "SELECT id,version,status,payload FROM creative_memory WHERE organization_id=$1 AND project_id=$2 AND id=$3 AND status='active' AND payload->>'scope'='company' AND payload->>'kind'='lesson'",
          [actor.organizationId, sourceProjectId, memoryId],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'SHARED_LESSON_NOT_FOUND');
      await this.source(c, actor, sourceProjectId, row.payload);
      const { series: _series, ...rest } = row.payload;
      void _series;
      return {
        ...rest,
        scope: 'project' as const,
        source: { ...rest.source, projectId: rest.source.projectId ?? sourceProjectId },
        reason:
          rest.reason.slice(0, 1500) +
          `\nПеренесено явно из ${sourceProjectId}, правило ${memoryId} v${row.version}.`,
      };
    });
    return this.save(actor, projectId, { status: 'proposed', payload });
  }
}
