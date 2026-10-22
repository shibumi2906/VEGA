import type { ComicDocument } from './index.js';
import { comicContainers } from './index.js';

export interface LetteringObject {
  id: string;
  panelId: string;
  kind: 'speech' | 'thought' | 'caption' | 'sfx';
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  order: number;
  /** Bounded local SVG path; no markup, transforms or external references. */
  path: string;
}
export interface LanguageLayer {
  id: string;
  language: string;
  direction: 'ltr' | 'rtl';
  adaptation: 'original' | 'explicit-rtl';
  objects: LetteringObject[];
}
export function safePath(path: string) {
  if (
    typeof path !== 'string' ||
    path.length > 20000 ||
    !/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\s-]*$/.test(path)
  )
    throw new Error('UNSAFE_VECTOR_PATH');
  const tokens = path.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) ?? [];
  if (tokens.some((t) => !/^[a-zA-Z]$/.test(t) && (!Number.isFinite(+t) || Math.abs(+t) > 100000)))
    throw new Error('VECTOR_COORDINATE_LIMIT');
  if (path && !/^[Mm]/.test(path.trim())) throw new Error('VECTOR_MOVE_REQUIRED');
}
export function validateLettering(d: ComicDocument) {
  const layers = d.languageLayers ?? [];
  if (!Array.isArray(layers) || layers.length > 30) throw new Error('LANGUAGE_LAYERS_INVALID');
  const ids = new Set<string>();
  const panels = new Set(comicContainers(d).flatMap((c) => c.panels.map((p) => p.id)));
  for (const layer of layers) {
    if (
      !/^[a-f0-9-]{36}$/i.test(layer.id) ||
      ids.has(layer.id) ||
      !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(layer.language) ||
      !['ltr', 'rtl'].includes(layer.direction) ||
      (layer.direction === 'rtl'
        ? layer.adaptation !== 'explicit-rtl'
        : layer.adaptation !== 'original') ||
      !Array.isArray(layer.objects) ||
      layer.objects.length > 2000
    )
      throw new Error('LANGUAGE_LAYER_INVALID');
    ids.add(layer.id);
    const orders = new Set<string>();
    for (const o of layer.objects) {
      if (
        !/^[a-f0-9-]{36}$/i.test(o.id) ||
        ids.has(o.id) ||
        !panels.has(o.panelId) ||
        !['speech', 'thought', 'caption', 'sfx'].includes(o.kind) ||
        typeof o.text !== 'string' ||
        o.text.length > 10000 ||
        ![o.x, o.y, o.width, o.height, o.fontSize].every(Number.isFinite) ||
        o.x < 0 ||
        o.y < 0 ||
        o.width <= 0 ||
        o.height <= 0 ||
        o.width > 20000 ||
        o.height > 100000 ||
        o.fontSize < 1 ||
        o.fontSize > 1000 ||
        !Number.isInteger(o.order) ||
        o.order < 0 ||
        orders.has(`${o.panelId}:${o.order}`)
      )
        throw new Error('LETTERING_OBJECT_INVALID');
      ids.add(o.id);
      orders.add(`${o.panelId}:${o.order}`);
      safePath(o.path);
    }
  }
}
export function letteringIssues(d: ComicDocument) {
  const panels = comicContainers(d).flatMap((c) => c.panels);
  return (d.languageLayers ?? []).flatMap((l) =>
    l.objects.flatMap((o) => {
      const p = panels.find((p) => p.id === o.panelId)!;
      const issues: { layerId: string; objectId: string; code: string }[] = [];
      const add = (code: string) => issues.push({ layerId: l.id, objectId: o.id, code });
      if (o.x + o.width > p.width || o.y + o.height > p.height) add('LETTERING_BOUNDS');
      // Conservative estimate; final renderer also measures actual DOM overflow.
      if ([...o.text].length * o.fontSize * o.fontSize * 0.65 > o.width * o.height)
        add('TEXT_OVERFLOW');
      if (o.fontSize < (d.format === 'comic' ? 2.5 : 12)) add('TEXT_TOO_SMALL');
      if (
        l.objects.some(
          (b) =>
            b.id !== o.id &&
            b.panelId === o.panelId &&
            o.x < b.x + b.width &&
            b.x < o.x + o.width &&
            o.y < b.y + b.height &&
            b.y < o.y + o.height,
        )
      )
        add('LETTERING_OVERLAP');
      return issues;
    }),
  );
}
/** Translation changes lettering only. RTL adaptation is explicit; artwork is never mirrored. */
export function replaceLanguage(d: ComicDocument, layer: LanguageLayer) {
  const next = structuredClone(d);
  next.languageLayers = [
    ...(next.languageLayers ?? []).filter((l) => l.id !== layer.id),
    structuredClone(layer),
  ];
  validateLettering(next);
  return next;
}
