import { validateRef, type VersionRef } from '../adaptations/index.js';
export interface BoardPanel {
  id: string;
  source: Extract<VersionRef, { kind: 'director' }>;
  description: string;
  camera: string;
  durationMs: number;
  location: string;
  characters: string[];
  vfx: string;
  imageVersionId: string | null;
  notes: string;
}
export interface StoryboardDocument {
  schemaVersion: 1;
  title: string;
  panels: BoardPanel[];
}
export function validateStoryboard(d: StoryboardDocument) {
  if (
    !d ||
    d.schemaVersion !== 1 ||
    typeof d.title !== 'string' ||
    !d.title.trim() ||
    d.title.length > 300 ||
    !Array.isArray(d.panels) ||
    d.panels.length > 500
  )
    throw new Error('STORYBOARD_INVALID');
  const ids = new Set<string>();
  for (const p of d.panels) {
    if (!/^[a-f0-9-]{36}$/i.test(p.id) || ids.has(p.id))
      throw new Error('STORYBOARD_PANEL_ID_INVALID');
    ids.add(p.id);
    validateRef(p.source);
    if (
      p.source.kind !== 'director' ||
      !Number.isSafeInteger(p.durationMs) ||
      p.durationMs < 1 ||
      p.durationMs > 86400000 ||
      !Array.isArray(p.characters) ||
      p.characters.length > 100 ||
      [...p.characters, p.description, p.camera, p.location, p.vfx, p.notes].some(
        (s) => typeof s !== 'string' || s.length > 10000,
      ) ||
      (p.imageVersionId !== null && !/^[a-f0-9-]{36}$/i.test(p.imageVersionId))
    )
      throw new Error('STORYBOARD_PANEL_INVALID');
  }
}
export function storyboardRows(d: StoryboardDocument) {
  validateStoryboard(d);
  let time = 0;
  return d.panels.map((p, i) => {
    const row = {
      ...p,
      number: i + 1,
      startMs: time,
      endMs: time + p.durationMs,
      placeholder: p.imageVersionId === null,
    };
    time += p.durationMs;
    return row;
  });
}
