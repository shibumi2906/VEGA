export interface FrameRate {
  numerator: number;
  denominator: number;
}
export function validateFps(f: FrameRate) {
  if (!f || !['24/1', '25/1', '30/1', '30000/1001'].includes(`${f.numerator}/${f.denominator}`))
    throw new Error('MEDIA_FPS_UNSUPPORTED');
}
export function frameSeconds(frame: number, fps: FrameRate) {
  validateFps(fps);
  if (!Number.isSafeInteger(frame) || frame < 0 || frame > 216000)
    throw new Error('MEDIA_FRAME_INVALID');
  return (frame * fps.denominator) / fps.numerator;
}
export interface MediaClip {
  id: string;
  sourceId: string | null;
  imageVersionId: string | null;
  shotPanelId: string | null;
  startFrame: number;
  trimFrame: number;
  durationFrames: number;
  caption: string;
  notes: string;
}
export interface MediaTrack {
  id: string;
  kind: 'shots' | 'dialogue' | 'music' | 'fx' | 'temp-voice';
  muted: boolean;
  volume: number;
  clips: MediaClip[];
}
export interface MediaTimeline {
  schemaVersion: 1;
  title: string;
  storyboardRevisionId: string | null;
  fps: FrameRate;
  durationFrames: number;
  tracks: MediaTrack[];
  markers: { id: string; frame: number; text: string }[];
  notes: string;
}
export function validateTimeline(d: MediaTimeline) {
  if (
    !d ||
    d.schemaVersion !== 1 ||
    typeof d.title !== 'string' ||
    !d.title.trim() ||
    d.title.length > 300 ||
    typeof d.notes !== 'string' ||
    d.notes.length > 10000 ||
    !Array.isArray(d.tracks) ||
    d.tracks.length > 12 ||
    !Array.isArray(d.markers) ||
    d.markers.length > 300
  )
    throw new Error('MEDIA_TIMELINE_INVALID');
  validateFps(d.fps);
  frameSeconds(d.durationFrames, d.fps);
  if (d.durationFrames < 1 || frameSeconds(d.durationFrames, d.fps) > 120)
    throw new Error('MEDIA_DURATION_LIMIT');
  if (d.storyboardRevisionId !== null && !/^[a-f0-9-]{36}$/i.test(d.storyboardRevisionId))
    throw new Error('MEDIA_STORYBOARD_REF_INVALID');
  const ids = new Set<string>();
  const id = (v: string) => {
    if (!/^[a-f0-9-]{36}$/i.test(v) || ids.has(v)) throw new Error('MEDIA_ID_INVALID');
    ids.add(v);
  };
  for (const t of d.tracks) {
    id(t.id);
    if (
      !['shots', 'dialogue', 'music', 'fx', 'temp-voice'].includes(t.kind) ||
      typeof t.muted !== 'boolean' ||
      !Number.isFinite(t.volume) ||
      t.volume < 0 ||
      t.volume > 2 ||
      !Array.isArray(t.clips) ||
      t.clips.length > 200
    )
      throw new Error('MEDIA_TRACK_INVALID');
    const spans: { start: number; end: number }[] = [];
    for (const c of t.clips) {
      id(c.id);
      for (const n of [c.startFrame, c.trimFrame, c.durationFrames]) frameSeconds(n, d.fps);
      if (
        c.durationFrames < 1 ||
        c.startFrame + c.durationFrames > d.durationFrames ||
        [c.sourceId, c.imageVersionId, c.shotPanelId].some(
          (s) => s !== null && !/^[a-f0-9-]{36}$/i.test(s),
        ) ||
        Boolean(c.sourceId) === Boolean(c.imageVersionId) ||
        (!c.sourceId && t.kind !== 'shots') ||
        [c.caption, c.notes].some((s) => typeof s !== 'string' || s.length > 4000)
      )
        throw new Error('MEDIA_CLIP_INVALID');
      spans.push({ start: c.startFrame, end: c.startFrame + c.durationFrames });
    }
    spans.sort((a, b) => a.start - b.start);
    if (spans.some((s, i) => i > 0 && s.start < spans[i - 1]!.end))
      throw new Error('MEDIA_TRACK_OVERLAP');
  }
  for (const m of d.markers) {
    id(m.id);
    frameSeconds(m.frame, d.fps);
    if (m.frame > d.durationFrames || typeof m.text !== 'string' || m.text.length > 1000)
      throw new Error('MEDIA_MARKER_INVALID');
  }
}
