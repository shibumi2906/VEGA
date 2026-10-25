import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  resolveRoute,
  planShortForm,
  type ShortFormPlan,
  type ModelRoute,
} from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { IdentityError, type Actor } from '../../identity/service.js';
import { Seeds, type SeedInput } from '../../projects/seed/service.js';
import { normalizeGenerationSeed } from '../../projects/seed/generation.js';
import { AiService } from '../service.js';
import { buildContext } from '../context/manifest.js';
export interface StoryPlan {
  schemaVersion: 1;
  fake: true;
  planner: 'deterministic-template-v1';
  route: ModelRoute;
  seed: { id: string; version: number; hash: string };
  strictMode: boolean;
  shortForm?: ShortFormPlan;
  proposedFacts: { statement: string; origin: 'user'; status: 'proposed' }[];
  assumptions: { id: string; statement: string; status: 'proposed'; significant: boolean }[];
  proposedCanon: { statement: string; source: 'seed' | 'assumption'; status: 'proposed' }[];
  expectedSceneSet: string[];
  chunks: {
    sceneId: string;
    heading: string;
    targetWords: number;
    dependsOn: string[];
    checkpoint: string;
  }[];
}
export class StoryPlans {
  constructor(readonly ai: AiService) {}
  async create(
    actor: Actor,
    projectId: string,
    input: {
      seed: Partial<SeedInput>;
      sceneCount?: number;
      targetWords?: number;
      strictMode?: boolean;
      routeId?: string;
    },
  ) {
    const seed = normalizeGenerationSeed(input.seed),
      shortForm = seed.brief ? planShortForm(seed.synopsis, seed.brief) : undefined,
      sceneCount = shortForm ? shortForm.beats.length : (input.sceneCount ?? 3),
      targetWords = input.targetWords ?? 40,
      strictMode = input.strictMode ?? false;
    if (
      !Number.isInteger(sceneCount) ||
      sceneCount < 1 ||
      sceneCount > 100 ||
      !Number.isInteger(targetWords) ||
      targetWords < 20 ||
      targetWords > 1000 ||
      typeof strictMode !== 'boolean'
    )
      throw new IdentityError(422, 'AI_PLAN_INVALID');
    // Validate policy before writing a source. All mutations then share one transaction.
    return this.ai.works.projects.run(actor, async (c) => {
      const project = await this.ai.works.projects.load(c, actor, projectId, 'works.write', true);
      await this.ai.works.projects.load(c, actor, projectId, 'ai.run');
      if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      const route = resolveRoute(input.routeId ?? 'story.plan-fake-1', 'story.plan');
      const policy = await this.ai.policy(c, actor);
      buildContext([], route, policy);
      const saved = await new Seeds(this.ai.works.projects).createIn(
          c,
          actor,
          projectId,
          seed,
          true,
        ),
        version = saved.version,
        seedId = saved.id;
      const facts = (
        [seed.synopsis, seed.world, seed.characters].filter((s) => s?.trim()) as string[]
      ).map((statement) => ({ statement, origin: 'user' as const, status: 'proposed' as const }));
      const assumptions = (
        shortForm
          ? [
              'Параметры подачи сохранены в плане и могут быть изменены в следующем запросе.',
              'Хронометраж приблизительный: нужна читка на выбранном языке.',
              'Утверждения из темы ещё не проверены. Поиск источников не выполнен.',
            ]
          : [
              ...(!seed.synopsis.trim() ? ['Plot and ending are unspecified.'] : []),
              ...(!seed.world?.trim() ? ['World and time period are unspecified.'] : []),
              ...(!seed.characters?.trim() ? ['Characters and motives are unspecified.'] : []),
            ]
      ).map((statement) => ({
        id: randomUUID(),
        statement,
        status: 'proposed' as const,
        significant: true,
      }));
      const ids = Array.from({ length: sceneCount }, () => randomUUID());
      const document: StoryPlan = {
        schemaVersion: 1,
        fake: true,
        planner: 'deterministic-template-v1',
        route,
        seed: {
          id: seedId,
          version,
          hash: contentHash(canonicalJson({ ...seed, origin: 'user' })),
        },
        strictMode,
        ...(shortForm ? { shortForm } : {}),
        proposedFacts: facts,
        assumptions,
        proposedCanon: [
          ...(shortForm ? [] : facts).map((f) => ({
            statement: f.statement,
            source: 'seed' as const,
            status: 'proposed' as const,
          })),
          ...(shortForm ? [] : assumptions).map((a) => ({
            statement: a.statement,
            source: 'assumption' as const,
            status: 'proposed' as const,
          })),
        ],
        expectedSceneSet: ids,
        chunks: ids.map((sceneId, i) => ({
          sceneId,
          heading: shortForm?.beats[i]?.heading ?? `INT. PROPOSED SCENE ${i + 1} - DAY`,
          targetWords: shortForm?.beats[i]?.targetWords ?? targetWords,
          dependsOn: i ? [ids[i - 1]!] : [],
          checkpoint: 'scene:' + sceneId,
        })),
      };
      const id = randomUUID();
      await c.query(
        'INSERT INTO ai_story_plans(id,organization_id,project_id,seed_id,document,canonical_hash) VALUES($1,$2,$3,$4,$5,$6)',
        [
          id,
          actor.organizationId,
          projectId,
          seedId,
          JSON.stringify(document),
          contentHash(canonicalJson(document)),
        ],
      );
      return { id, document, reviewRequired: strictMode };
    });
  }
  async load(c: PoolClient, actor: Actor, projectId: string, id: string) {
    await this.ai.works.projects.load(c, actor, projectId, 'works.read');
    const row = (
      await c.query<{
        id: string;
        seed_id: string;
        document: StoryPlan;
        canonical_hash: string;
        confirmed_at: Date | null;
      }>('SELECT * FROM ai_story_plans WHERE organization_id=$1 AND project_id=$2 AND id=$3', [
        actor.organizationId,
        projectId,
        id,
      ])
    ).rows[0];
    if (!row) throw new IdentityError(404, 'AI_PLAN_NOT_FOUND');
    return row;
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.ai.works.projects.run(actor, (c) => this.load(c, actor, projectId, id));
  }
  list(actor: Actor, projectId: string) {
    return this.ai.works.projects.run(actor, async (c) => {
      await this.ai.works.projects.load(c, actor, projectId, 'works.read');
      return {
        items: (
          await c.query(
            'SELECT id,document,confirmed_at FROM ai_story_plans WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 50',
            [actor.organizationId, projectId],
          )
        ).rows,
      };
    });
  }
  confirm(actor: Actor, projectId: string, id: string) {
    return this.ai.works.projects.run(actor, async (c) => {
      await this.ai.works.projects.load(c, actor, projectId, 'works.write');
      const plan = await this.load(c, actor, projectId, id);
      await c.query(
        'UPDATE ai_story_plans SET confirmed_at=coalesce(confirmed_at,clock_timestamp()) WHERE id=$1',
        [id],
      );
      return { id, confirmed: true, strictMode: plan.document.strictMode };
    });
  }
}
