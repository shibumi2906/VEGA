import { randomUUID } from 'node:crypto';
import {
  contentHash,
  canonicalJson,
  comicContainers,
  comicScriptPanels,
  geminiImageRoute,
  type ComicDocument,
  type VersionRef,
} from '@vega/domain';
import { Comics } from '../../comics/service.js';
import { Adaptations } from '../../adaptations/service.js';
import { VisualGeneration } from '../visual/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import type { PoolClient, WorkScope } from '@vega/persistence';

export class ComicGeneration {
  constructor(
    readonly comics: Comics,
    readonly visual: VisualGeneration,
  ) {}
  get works() {
    return this.visual.ai.works;
  }
  private async script(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    workId: string,
    revisionId: string,
  ) {
    const { rows } = await c.query<{ branch_id: string; title: string; style: string | null }>(
      `SELECT b.id AS branch_id, artifact->>'title' AS title,
              coalesce(r.input->'formatPreferences'->'comic'->>'style', r.input->>'style') AS style
         FROM creative_requests r CROSS JOIN LATERAL jsonb_array_elements(r.artifact_refs) artifact
         JOIN work_branches b ON b.id=(artifact->>'branchId')::uuid AND b.work_id=$3
        WHERE r.organization_id=$1 AND r.project_id=$2 AND r.state='completed'
          AND artifact->>'format'='comic' AND artifact->>'workId'=$3::uuid::text
          AND b.head_revision_id=$4
        LIMIT 1`,
      [actor.organizationId, projectId, workId, revisionId],
    );
    const row = rows[0];
    if (!row) throw new IdentityError(409, 'COMIC_SCRIPT_REVISION_CHANGED');
    const scope: WorkScope = {
      organizationId: actor.organizationId,
      projectId,
      workId,
      branchId: row.branch_id,
    };
    await this.works.authorize(c, actor, scope);
    const revision = await this.works.read(c, scope, revisionId);
    const script = revision.nodes
      .filter((node) => node.kind !== 'root')
      .sort((a, b) => a.position - b.position)
      .map((node) => node.text ?? '')
      .join('\n\n');
    return { scope, panels: comicScriptPanels(script), title: row.title, style: row.style, script };
  }
  private async panelJobs(c: PoolClient, scope: WorkScope, revisionId: string) {
    const { rows } = await c.query<{
      id: string;
      panelIndex: number;
      state: string;
      uploadId: string | null;
      code: string | null;
    }>(
      `SELECT DISTINCT ON (j.input->'comic'->>'panelIndex')
              j.id,(j.input->'comic'->>'panelIndex')::int AS "panelIndex",
              CASE
                WHEN j.state='waiting_external' AND j.lease_until<clock_timestamp()
                  THEN 'reconciliation_required'
                WHEN j.state='running' AND j.lease_until<clock_timestamp()
                  THEN 'retry_wait'
                ELSE j.state
              END AS state,
              j.result->>'uploadId' AS "uploadId", coalesce(j.result->>'code',j.error_class) AS code
         FROM jobs j
        WHERE j.organization_id=$1 AND j.project_id=$2 AND j.kind='visual.generate'
          AND j.input->'comic'->>'workId'=$3 AND j.input->'comic'->>'revisionId'=$4
        ORDER BY j.input->'comic'->>'panelIndex',j.created_at DESC,j.id DESC`,
      [scope.organizationId, scope.projectId, scope.workId, revisionId],
    );
    return rows;
  }
  illustrations(actor: Actor, projectId: string, workId: string, revisionId: string) {
    return this.works.projects.run(actor, async (c) => {
      const script = await this.script(c, actor, projectId, workId, revisionId);
      return {
        panels: script.panels,
        jobs: await this.panelJobs(c, script.scope, revisionId),
        maxMicrosPerPanel: geminiImageRoute.price.microsPerUnit,
      };
    });
  }
  illustrate(
    actor: Actor,
    projectId: string,
    workId: string,
    revisionId: string,
    panelIndex: number,
  ) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        const script = await this.script(c, actor, projectId, workId, revisionId);
        await this.works.authorize(c, actor, script.scope, true);
        const panel = script.panels[panelIndex];
        if (!panel) throw new IdentityError(404, 'COMIC_PANEL_NOT_FOUND');
        const prior = (await this.panelJobs(c, script.scope, revisionId)).find(
          (job) => job.panelIndex === panelIndex,
        );
        if (prior && !['failed', 'cancelled'].includes(prior.state)) return { id: prior.id };
        const route = geminiImageRoute;
        const quote = await this.visual.ai.budget.quote(
          actor,
          projectId,
          route.id,
          route.capability,
          1,
        );
        const prompt = [
          'Draw exactly one finished comic panel. Use the visual description and action below.',
          'Keep the recurring characters and palette consistent. Leave captions and speech bubbles out; their wording stays in the script.',
          'Comic: ' + script.title,
          'Style: ' + (script.style ?? 'cohesive sequential comic illustration').slice(0, 300),
          'Story opening and character context: ' +
            script.script.split(/\n(?=## )/)[0]!.slice(0, 440),
          'Target panel: ' + panel.text.slice(0, 1700),
        ].join('\n');
        return this.visual.create(actor, projectId, {
          key: randomUUID(),
          sourceVersionId: null,
          bibleVersionId: null,
          maskEditId: null,
          quoteId: quote.id,
          seed: 0,
          comic: { ...script.scope, revisionId, panelIndex },
          gemini: { prompt, mode: 'generate', size: '1K', referenceIds: [] },
        });
      },
    );
  }
  plan(actor: Actor, projectId: string, sources: VersionRef[], format: 'comic' | 'manhwa') {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.works.projects.load(c, actor, projectId, 'ai.run');
        if (
          !['comic', 'manhwa'].includes(format) ||
          !Array.isArray(sources) ||
          !sources.length ||
          sources.length > 100 ||
          sources.some((s) => s.kind !== 'revision')
        )
          throw new IdentityError(422, 'COMIC_SCENES_REQUIRED');
        const mappings: NonNullable<ComicDocument['panelSources']> = [];
        const containers = [];
        for (const source of sources) {
          await new Adaptations(this.works).authorizeRef(c, actor, projectId, source);
          if (source.kind !== 'revision') throw new IdentityError(422, 'COMIC_SCENES_REQUIRED');
          const revision = await this.works.read(
            c,
            { organizationId: actor.organizationId, ...source },
            source.revisionId,
          );
          const node = revision.nodes.find((n) => n.id === source.nodeId)!;
          const panelId = randomUUID();
          containers.push({
            id: randomUUID(),
            width: format === 'comic' ? 210 : 800,
            height: format === 'comic' ? 297 : 1200,
            safe: format === 'comic' ? 10 : 30,
            panels: [
              {
                id: panelId,
                x: format === 'comic' ? 10 : 30,
                y: format === 'comic' ? 10 : 30,
                width: format === 'comic' ? 190 : 740,
                height: format === 'comic' ? 277 : 1140,
                order: 0,
                notes:
                  'Fake panel plan: ' + String(node.text ?? node.data.title ?? '').slice(0, 1000),
              },
            ],
            ...(format === 'manhwa' ? { gapAfter: 80 } : {}),
          });
          mappings.push({ panelId, source, sourceHash: revision.hash });
        }
        const document: ComicDocument = {
          schemaVersion: 1,
          title: 'Scene panels · Fake',
          format,
          direction: format === 'comic' ? 'ltr' : 'vertical',
          series: { id: randomUUID(), title: 'Series' },
          issues: [
            {
              id: randomUUID(),
              title: 'Issue',
              chapters: [
                {
                  id: randomUUID(),
                  title: 'Chapter',
                  pages: format === 'comic' ? containers : [],
                  chunks:
                    format === 'manhwa' ? containers.map((c) => ({ ...c, gapAfter: 80 })) : [],
                  spreads: [],
                },
              ],
            },
          ],
          imageLayers: [],
          languageLayers: [],
          panelSources: mappings,
        };
        const saved = await this.comics.save(actor, projectId, { document, expectedVersion: 0 });
        return {
          ...saved,
          fake: true,
          provider: 'local-deterministic-fake',
          costMicros: '0',
          mapping: mappings,
        };
      },
    );
  }
  async proposeImage(
    actor: Actor,
    projectId: string,
    id: string,
    panelId: string,
    input: Parameters<VisualGeneration['create']>[2],
  ) {
    const row = await this.comics.get(actor, projectId, id);
    if (!comicContainers(row.document).some((c) => c.panels.some((p) => p.id === panelId)))
      throw new IdentityError(404, 'COMIC_PANEL_NOT_FOUND');
    return this.visual.create(actor, projectId, input);
  }
  attachImage(
    actor: Actor,
    projectId: string,
    id: string,
    input: { panelId: string; jobId: string; layerId?: string; expectedVersion: number },
  ) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        const row = await this.comics.get(actor, projectId, id),
          proposal = await this.visual.get(actor, input.jobId);
        const bibleVersionId = proposal.request.input.bibleVersionId;
        if (
          proposal.project_id !== projectId ||
          proposal.decision !== 'accepted' ||
          !proposal.result_version_id ||
          !bibleVersionId
        )
          throw new IdentityError(409, 'COMIC_REVIEWED_IMAGE_REQUIRED');
        if (
          !comicContainers(row.document).some((c) => c.panels.some((p) => p.id === input.panelId))
        )
          throw new IdentityError(404, 'COMIC_PANEL_NOT_FOUND');
        const document = structuredClone(row.document);
        const existing = input.layerId
          ? document.imageLayers.find((l) => l.id === input.layerId && l.panelId === input.panelId)
          : undefined;
        if (input.layerId && !existing) throw new IdentityError(404, 'COMIC_IMAGE_LAYER_NOT_FOUND');
        const next = {
          id: existing?.id ?? randomUUID(),
          panelId: input.panelId,
          assetVersionId: proposal.result_version_id,
          bibleVersionId,
          opacity: existing?.opacity ?? 1,
        };
        if (existing) Object.assign(existing, next);
        else document.imageLayers.push(next);
        const saved = await this.comics.save(actor, projectId, {
          document,
          comicId: row.comic_id,
          expectedVersion: input.expectedVersion,
        });
        return {
          ...saved,
          changedLayerId: next.id,
          artworkHash: contentHash(canonicalJson(document.imageLayers)),
        };
      },
    );
  }
}
