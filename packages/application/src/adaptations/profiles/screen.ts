import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, type SnapshotNode, type VersionRef } from '@vega/domain';
import { AiService, type AiRequest } from '../../ai/service.js';
import { buildContext } from '../../ai/context/manifest.js';
import { Adaptations } from '../service.js';
import { AdaptationMappings } from '../mapping/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export interface ScreenProfile {
  format: 'film' | 'series' | 'vertical' | 'shorts';
  seasons: number;
  episodes: number;
  targetMs: number;
  orientation: 'landscape' | 'portrait';
  safeZones: { top: number; bottom: number; left: number; right: number };
  arcs: string[];
}
export function screenProfile(format: ScreenProfile['format']): ScreenProfile {
  return {
    format,
    seasons: 1,
    episodes: format === 'series' ? 6 : format === 'vertical' ? 3 : 1,
    targetMs:
      format === 'film'
        ? 5400000
        : format === 'series'
          ? 2400000
          : format === 'vertical'
            ? 90000
            : 30000,
    orientation: ['vertical', 'shorts'].includes(format) ? 'portrait' : 'landscape',
    safeZones: { top: 0.1, bottom: 0.2, left: 0.08, right: 0.08 },
    arcs: ['choice', 'consequence'],
  };
}
export function screenStructure(
  profile: ScreenProfile,
  refs: Extract<VersionRef, { kind: 'revision' }>[],
) {
  if (
    !['film', 'series', 'vertical', 'shorts'].includes(profile.format) ||
    !refs.length ||
    refs.length > 100 ||
    !Number.isSafeInteger(profile.seasons) ||
    profile.seasons < 1 ||
    profile.seasons > 10 ||
    !Number.isSafeInteger(profile.episodes) ||
    profile.episodes < 1 ||
    profile.episodes > 50 ||
    profile.episodes * profile.seasons > 50 ||
    !Number.isSafeInteger(profile.targetMs) ||
    profile.targetMs < 1000 ||
    profile.targetMs > 14400000 ||
    !['portrait', 'landscape'].includes(profile.orientation) ||
    !profile.arcs.length ||
    profile.arcs.length > 50 ||
    profile.arcs.some((a) => !a.trim() || a.length > 200) ||
    Object.values(profile.safeZones).some((v) => !Number.isFinite(v) || v < 0 || v > 0.4) ||
    profile.safeZones.left + profile.safeZones.right >= 1 ||
    profile.safeZones.top + profile.safeZones.bottom >= 1
  )
    throw new IdentityError(422, 'SCREEN_PROFILE_INVALID');
  const root = randomUUID(),
    nodes: SnapshotNode[] = [
      {
        id: root,
        parentId: null,
        kind: 'root',
        position: 0,
        data: { type: 'screen_adaptation', screenProfile: profile },
      },
    ];
  const chunks: {
    nodeId: string;
    sceneId: string;
    heading: string;
    targetWords: number;
    seed: string;
  }[] = [];
  const add = (
    parentId: string,
    position: number,
    type: string,
    title: string,
    source?: (typeof refs)[number],
  ) => {
    const id = randomUUID();
    nodes.push({
      id,
      parentId,
      kind: type === 'scene_heading' ? 'scene' : 'beat',
      position,
      data: { type, title, ...(source ? { source } : {}) },
      text: title,
    });
    return id;
  };
  if (profile.format === 'film') {
    for (let act = 0; act < 3; act++) {
      const parent = add(root, act, 'act', `Act ${act + 1}`);
      for (const [i, ref] of refs.entries())
        if (Math.min(2, Math.floor((i * 3) / refs.length)) === act) {
          const scene = add(parent, i, 'scene_heading', `Film act ${act + 1} scene ${i + 1}`, ref),
            nodeId = add(scene, 0, 'action', 'Film action');
          chunks.push({
            nodeId,
            sceneId: scene,
            heading: `Film act ${act + 1} scene ${i + 1}`,
            targetWords: 40,
            seed: canonicalJson({
              format: profile.format,
              source: ref,
              arc: profile.arcs[act % profile.arcs.length],
            }),
          });
        }
    }
  } else {
    const seasons = profile.format === 'series' ? profile.seasons : 1;
    for (let s = 0; s < seasons; s++) {
      const season = add(
        root,
        s,
        profile.format === 'series' ? 'season' : 'collection',
        `${profile.format} ${s + 1}`,
      );
      for (let e = 0; e < profile.episodes; e++) {
        const episode = add(season, e, 'episode', `Episode ${e + 1}`),
          ref = refs[(s * profile.episodes + e) % refs.length]!;
        const phases =
          profile.format === 'shorts'
            ? ['hook', 'demonstration', 'payoff', 'call_to_action']
            : ['hook', 'conflict', 'cliffhanger'];
        for (const [i, phase] of phases.entries()) {
          const scene = add(
              episode,
              i,
              'scene_heading',
              `${profile.format} ${s + 1}.${e + 1} ${phase}`,
              ref,
            ),
            nodeId = add(scene, 0, phase, phase);
          chunks.push({
            nodeId,
            sceneId: scene,
            heading: `${profile.format} ${s + 1}.${e + 1} ${phase}`,
            targetWords: 20,
            seed: canonicalJson({
              format: profile.format,
              phase,
              source: ref,
              arc: profile.arcs[e % profile.arcs.length],
            }),
          });
        }
      }
    }
  }
  if (chunks.length > 100) throw new IdentityError(422, 'SCREEN_CHUNK_LIMIT');
  return { nodes, chunks };
}
export function screenTiming(nodes: SnapshotNode[], profile: ScreenProfile) {
  const computedMs = nodes
    .filter((n) => n.data.ai)
    .reduce(
      (sum, n) => sum + Math.round(((n.text?.trim().split(/\s+/).length ?? 0) * 60000) / 150),
      0,
    );
  const targetMs =
    profile.targetMs *
    (profile.format === 'film'
      ? 1
      : profile.episodes * (profile.format === 'series' ? profile.seasons : 1));
  return {
    targetMs,
    computedMs,
    deviationMs: computedMs - targetMs,
    issues: Math.abs(computedMs - targetMs) > targetMs * 0.1 ? ['TIMING_DEVIATION'] : [],
  };
}
export class ScreenAdaptations {
  readonly adaptations: Adaptations;
  constructor(readonly ai: AiService) {
    this.adaptations = new Adaptations(ai.works);
  }
  plan(actor: Actor, projectId: string, profileId: string, profile: ScreenProfile) {
    return this.ai.works.projects.run(actor, async (c) => {
      const row = await this.adaptations.load(c, actor, projectId, profileId);
      if (
        row.profile.format !== profile.format ||
        row.mandate.sources.some((r) => r.kind !== 'revision')
      )
        throw new IdentityError(422, 'SCREEN_SOURCES_INVALID');
      const refs = row.mandate.sources as Extract<VersionRef, { kind: 'revision' }>[];
      const structure = screenStructure(profile, refs);
      return {
        profileId,
        profile,
        refs,
        ...structure,
        hash: contentHash(canonicalJson({ profile, refs, profileHash: row.canonical_hash })),
        fake: true,
      };
    });
  }
  async start(
    actor: Actor,
    projectId: string,
    input: { profileId: string; profile: ScreenProfile; quoteId: string; planHash: string },
  ) {
    return this.ai.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.ai.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        const plan = await this.plan(actor, projectId, input.profileId, input.profile);
        if (plan.hash !== input.planHash) throw new IdentityError(412, 'SCREEN_PLAN_STALE');
        const reservation = await this.ai.budget.reserveIn(c, actor, projectId, input.quoteId),
          route = reservation.quote.route;
        if (
          route.capability !== 'screenplay.scene' ||
          reservation.quote.chunks !== plan.chunks.length ||
          reservation.quote.max_units < 100
        )
          throw new IdentityError(422, 'AI_BATCH_QUOTE_INVALID');
        const scope = await this.ai.works.repository.create(
          c,
          actor.organizationId,
          projectId,
          `${input.profile.format} · Fake`,
        );
        plan.nodes[0]!.data.profileId = input.profileId;
        const revision = await this.ai.works.repository.snapshot(c, scope, null, plan.nodes);
        const sources = await this.ai.sources(c, actor, scope, revision.id, plan.refs);
        const request: AiRequest = {
          scope,
          revisionId: revision.id,
          route,
          context: buildContext(sources.sources, route, await this.ai.policy(c, actor)),
          nodes: plan.nodes,
          tasks: plan.chunks,
          maxUnits: reservation.quote.max_units,
          kind: 'rewrite',
          sourceRefs: plan.refs,
        };
        const id = randomUUID();
        await this.ai.insert(c, actor, id, reservation.id, request);
        const mappings = new AdaptationMappings(this.adaptations);
        await mappings.forRevision(
          actor,
          projectId,
          input.profileId,
          scope,
          revision.id,
          plan.nodes,
        );
        return { id, scope, revisionId: revision.id, chunks: plan.chunks.length, fake: true };
      },
    );
  }
}
