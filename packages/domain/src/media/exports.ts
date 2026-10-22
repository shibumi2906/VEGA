import { frameSeconds, validateTimeline, type MediaTimeline } from './index.js';
export const mediaExportProfile = {
  id: 'h264-aac-720p-v1',
  width: 1280,
  height: 720,
  videoCodec: 'h264',
  audioCodec: 'aac',
  audioRate: 48000,
  source: 'master',
} as const;
export function mediaPreflight(d: MediaTimeline) {
  validateTimeline(d);
  const issues: string[] = [];
  const shots = d.tracks.filter((t) => t.kind === 'shots' && !t.muted);
  if (shots.length !== 1) issues.push('ONE_ACTIVE_SHOT_TRACK_REQUIRED');
  const clips = [...(shots[0]?.clips ?? [])].sort((a, b) => a.startFrame - b.startFrame);
  let at = 0;
  for (const c of clips) {
    if (c.startFrame !== at) issues.push('EMPTY_FRAME_GAP');
    at = c.startFrame + c.durationFrames;
  }
  if (at !== d.durationFrames) issues.push('EMPTY_FRAME_GAP');
  return [...new Set(issues)];
}
export function mediaSubtitles(d: MediaTimeline, format: 'vtt' | 'srt') {
  validateTimeline(d);
  const tracks = d.tracks.filter((t) => t.kind === 'dialogue' && !t.muted);
  const clips = (tracks.length ? tracks : d.tracks.filter((t) => t.kind === 'shots' && !t.muted))
    .flatMap((t) => t.clips)
    .filter((c) => c.caption.trim())
    .sort((a, b) => a.startFrame - b.startFrame);
  const time = (frame: number) => {
    const ms = Math.round(frameSeconds(frame, d.fps) * 1000);
    return (
      `${Math.floor(ms / 3600000)
        .toString()
        .padStart(2, '0')}:${Math.floor(ms / 60000) % 60}`.replace(/:(\d)$/, (m, a) => ':0' + a) +
      ':' +
      Math.floor((ms / 1000) % 60)
        .toString()
        .padStart(2, '0') +
      (format === 'srt' ? ',' : '.') +
      (ms % 1000).toString().padStart(3, '0')
    );
  };
  return (
    (format === 'vtt' ? 'WEBVTT\n\n' : '') +
    clips
      .map(
        (c, i) =>
          `${i + 1}\n${time(c.startFrame)} --> ${time(c.startFrame + c.durationFrames)}\n${c.caption
            .replaceAll('-->', '→')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replace(/\n\s*\n/g, '\n')}\n`,
      )
      .join('\n')
  );
}
