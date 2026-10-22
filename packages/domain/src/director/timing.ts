import type { DirectorDocument } from './index.js';
export interface TimingIssue {
  shotId: string;
  field: string;
  code: 'gap' | 'overlap' | 'transition' | 'incomplete';
}
export function directorTiming(d: DirectorDocument) {
  const issues: TimingIssue[] = [],
    scenes: { id: string; startMs: number; endMs: number; durationMs: number }[] = [],
    shots: { id: string; startMs: number; durationMs: number; endMs: number }[] = [];
  let previousEnd = 0;
  for (const scene of d.scenes) {
    const start = scene.shots[0]?.startMs ?? previousEnd;
    for (const shot of scene.shots) {
      if (
        !Number.isSafeInteger(shot.startMs) ||
        shot.startMs < 0 ||
        !Number.isSafeInteger(shot.durationMs) ||
        shot.durationMs <= 0 ||
        !Number.isSafeInteger(shot.overlapMs) ||
        shot.overlapMs < 0 ||
        shot.overlapMs >= shot.durationMs
      )
        throw new Error('DIRECTOR_TIME_INVALID');
      const delta = shot.startMs - previousEnd;
      if (delta > 0) issues.push({ shotId: shot.id, field: 'startMs', code: 'gap' });
      if (
        delta < 0 &&
        !(
          d.transitionProfile === 'overlap' &&
          shot.overlapMs === -delta &&
          shot.overlapMs < shot.durationMs &&
          shot.startMs >= (shots.at(-1)?.startMs ?? 0)
        )
      )
        issues.push({ shotId: shot.id, field: 'startMs', code: 'overlap' });
      if (shot.overlapMs && (d.transitionProfile !== 'overlap' || delta !== -shot.overlapMs))
        issues.push({ shotId: shot.id, field: 'overlapMs', code: 'transition' });
      if (
        !shot.action.trim() ||
        !shot.location.trim() ||
        !shot.camera.size.trim() ||
        !shot.camera.angle.trim() ||
        !shot.sound.length
      )
        issues.push({ shotId: shot.id, field: 'completeness', code: 'incomplete' });
      const endMs = shot.startMs + shot.durationMs;
      shots.push({ id: shot.id, startMs: shot.startMs, durationMs: shot.durationMs, endMs });
      previousEnd = endMs;
    }
    scenes.push({
      id: scene.id,
      startMs: start,
      endMs: previousEnd,
      durationMs: previousEnd - start,
    });
  }
  return {
    targetMs: d.targetMs,
    computedMs: Math.max(0, ...shots.map((s) => s.endMs)),
    differenceMs: Math.max(0, ...shots.map((s) => s.endMs)) - d.targetMs,
    scenes,
    shots,
    issues,
  };
}
