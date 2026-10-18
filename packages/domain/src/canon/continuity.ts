import { canonicalJson } from '../works/index.js';
import type { StoryTime, FactValue } from './index.js';
export interface ContinuityFact {
  id: string;
  fact_id: string;
  subject_entity_id: string;
  predicate: string;
  value: FactValue;
  story_time: StoryTime;
  sources: unknown[];
}
export interface TimelineEvent {
  id: string;
  event_id: string;
  label: string;
  kind: string;
  entity_id: string | null;
  story_time: StoryTime;
  expected_age: number | null;
  node_id: string | null;
  revision_id: string | null;
}
export interface Knowledge {
  id: string;
  entity_id: string;
  fact_id: string;
  fact_version_id: string;
  event_id: string;
  kind: 'learned' | 'used';
}
export interface CanonIssue {
  type: 'fact_conflict' | 'early_knowledge' | 'age';
  severity: 'error' | 'warning';
  left: string;
  right: string;
  sources: unknown[];
  scenes: string[];
  characterId?: string | undefined;
  factId?: string;
}
const sameClock = (a: StoryTime, b: StoryTime) => a.calendar === b.calendar && a.unit === b.unit;
const overlaps = (a: StoryTime, b: StoryTime) =>
  sameClock(a, b) && a.from < (b.to ?? Infinity) && b.from < (a.to ?? Infinity);
export function continuityIssues(
  facts: ContinuityFact[],
  events: TimelineEvent[],
  knowledge: Knowledge[],
): CanonIssue[] {
  const issues: CanonIssue[] = [];
  for (let i = 0; i < facts.length; i++)
    for (let k = i + 1; k < facts.length; k++) {
      const a = facts[i]!,
        b = facts[k]!;
      if (
        a.subject_entity_id === b.subject_entity_id &&
        a.predicate === b.predicate &&
        overlaps(a.story_time, b.story_time) &&
        canonicalJson(a.value) !== canonicalJson(b.value)
      )
        issues.push({
          type: 'fact_conflict',
          severity: 'error',
          left: a.id,
          right: b.id,
          sources: [...a.sources, ...b.sources],
          scenes: [],
        });
      if (issues.length >= 200) return issues;
    }
  for (const used of knowledge.filter((x) => x.kind === 'used')) {
    const scene = events.find((e) => e.event_id === used.event_id);
    if (!scene) continue;
    const learned = knowledge
      .filter(
        (k) => k.kind === 'learned' && k.entity_id === used.entity_id && k.fact_id === used.fact_id,
      )
      .map((k) => events.find((e) => e.event_id === k.event_id))
      .filter((e): e is TimelineEvent => Boolean(e) && sameClock(scene.story_time, e!.story_time))
      .sort((a, b) => a.story_time.from - b.story_time.from);
    const earliest = learned[0];
    if (!earliest || scene.story_time.from < earliest.story_time.from)
      issues.push({
        type: 'early_knowledge',
        severity: 'error',
        left: scene.id,
        right: earliest?.id ?? used.fact_version_id,
        sources: [used.fact_version_id],
        scenes: [scene.node_id ?? scene.id, ...(earliest ? [earliest.node_id ?? earliest.id] : [])],
        characterId: used.entity_id,
        factId: used.fact_id,
      });
    if (issues.length >= 200) return issues;
  }
  for (const e of events.filter((e) => e.kind === 'appearance')) {
    const birth = events.find(
      (b) =>
        b.kind === 'birth' && b.entity_id === e.entity_id && sameClock(b.story_time, e.story_time),
    );
    if (!birth) continue;
    const age =
      (e.story_time.from - birth.story_time.from) / (e.story_time.unit === 'day' ? 365.2425 : 1);
    if (
      age < 0 ||
      age > 150 ||
      (e.expected_age !== null && Math.abs(Number(e.expected_age) - age) > 1)
    )
      issues.push({
        type: 'age',
        severity: age < 0 ? 'error' : 'warning',
        left: birth.id,
        right: e.id,
        sources: [birth.id, e.id],
        scenes: [e.node_id ?? e.id],
        characterId: e.entity_id ?? undefined,
      });
    if (issues.length >= 200) return issues;
  }
  return issues;
}
