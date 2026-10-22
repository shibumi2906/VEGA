import type { VersionRef } from '../adaptations/index.js';
import { validateLettering, letteringIssues, type LanguageLayer } from './lettering.js';
export * from './lettering.js';
export interface Panel {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  order: number;
  notes: string;
}
export interface ComicContainer {
  id: string;
  width: number;
  height: number;
  safe: number;
  panels: Panel[];
}
export interface StripChunk extends ComicContainer {
  gapAfter: number;
}
export interface ComicChapter {
  id: string;
  title: string;
  pages: ComicContainer[];
  chunks: StripChunk[];
  spreads: { id: string; pageIds: [string, string] }[];
}
export interface ComicDocument {
  schemaVersion: 1;
  title: string;
  format: 'comic' | 'manhwa';
  direction: 'ltr' | 'rtl' | 'vertical';
  series: { id: string; title: string };
  issues: { id: string; title: string; chapters: ComicChapter[] }[];
  panelSources?: { panelId: string; source: VersionRef; sourceHash: string }[];
  languageLayers?: LanguageLayer[];
  imageLayers: {
    id: string;
    panelId: string;
    assetVersionId: string;
    bibleVersionId: string;
    opacity: number;
  }[];
}
export type PanelCommand =
  | { type: 'resize'; panelId: string; x: number; y: number; width: number; height: number }
  | { type: 'reorder'; containerId: string; panelIds: string[] }
  | { type: 'split'; panelId: string; axis: 'x' | 'y'; ratio: number; newPanelId: string }
  | { type: 'merge'; targetId: string; sourceId: string }
  | {
      type: 'grid';
      containerId: string;
      rows: number;
      columns: number;
      gap: number;
      newPanelIds: string[];
    };
export const comicContainers = (d: ComicDocument) =>
  d.issues.flatMap((i) =>
    i.chapters.flatMap((ch) => (d.format === 'comic' ? ch.pages : ch.chunks)),
  );
export function validateComic(d: ComicDocument) {
  const ids = new Set<string>(),
    panels = new Set<string>();
  const id = (s: string) => {
    if (!/^[a-f0-9-]{36}$/i.test(s) || ids.has(s)) throw new Error('COMIC_ID_INVALID');
    ids.add(s);
  };
  const finite = (n: number, min: number, max: number) =>
    Number.isFinite(n) && n >= min && n <= max;
  if (
    d.schemaVersion !== 1 ||
    !d.title?.trim() ||
    d.title.length > 300 ||
    !['comic', 'manhwa'].includes(d.format) ||
    (d.format === 'manhwa' ? d.direction !== 'vertical' : !['ltr', 'rtl'].includes(d.direction)) ||
    !d.series ||
    !Array.isArray(d.issues) ||
    !d.issues.length ||
    d.issues.length > 30 ||
    !Array.isArray(d.imageLayers) ||
    d.imageLayers.length > 1000
  )
    throw new Error('COMIC_DOCUMENT_INVALID');
  id(d.series.id);
  let count = 0;
  for (const issue of d.issues) {
    id(issue.id);
    if (!issue.chapters.length || issue.chapters.length > 100)
      throw new Error('COMIC_CHAPTER_INVALID');
    for (const ch of issue.chapters) {
      id(ch.id);
      if (
        !Array.isArray(ch.pages) ||
        !Array.isArray(ch.chunks) ||
        !Array.isArray(ch.spreads) ||
        (d.format === 'comic'
          ? ch.chunks.length > 0 || !ch.pages.length
          : ch.pages.length > 0 || ch.spreads.length > 0 || !ch.chunks.length)
      )
        throw new Error('COMIC_FLOW_INVALID');
      for (const spread of ch.spreads) {
        id(spread.id);
        if (
          spread.pageIds.length !== 2 ||
          spread.pageIds[0] === spread.pageIds[1] ||
          !spread.pageIds.every((pid) => ch.pages.some((p) => p.id === pid))
        )
          throw new Error('COMIC_SPREAD_INVALID');
      }
      const containers = d.format === 'comic' ? ch.pages : ch.chunks;
      for (const container of containers) {
        id(container.id);
        if (
          ++count > 200 ||
          !finite(container.width, 1, 20000) ||
          !finite(container.height, 1, 100000) ||
          !finite(container.safe, 0, Math.min(container.width, container.height) / 3) ||
          !Array.isArray(container.panels) ||
          container.panels.length > 100
        )
          throw new Error('COMIC_CONTAINER_INVALID');
        if (d.format === 'manhwa' && !finite((container as StripChunk).gapAfter, 0, 20000))
          throw new Error('COMIC_GAP_INVALID');
        const orders = new Set<number>();
        for (const p of container.panels) {
          id(p.id);
          panels.add(p.id);
          if (
            !finite(p.x, 0, container.width) ||
            !finite(p.y, 0, container.height) ||
            !finite(p.width, 1, container.width) ||
            !finite(p.height, 1, container.height) ||
            p.x + p.width > container.width + 0.001 ||
            p.y + p.height > container.height + 0.001 ||
            !Number.isInteger(p.order) ||
            p.order < 0 ||
            orders.has(p.order) ||
            typeof p.notes !== 'string' ||
            p.notes.length > 2000
          )
            throw new Error('COMIC_PANEL_INVALID');
          orders.add(p.order);
        }
      }
    }
  }
  if (
    d.panelSources &&
    (!Array.isArray(d.panelSources) ||
      d.panelSources.length > 2000 ||
      d.panelSources.some((s) => !panels.has(s.panelId) || !/^[a-f0-9]{64}$/.test(s.sourceHash)))
  )
    throw new Error('COMIC_SOURCE_MAPPING_INVALID');
  validateLettering(d);
  for (const layer of d.imageLayers) {
    id(layer.id);
    if (
      !panels.has(layer.panelId) ||
      !finite(layer.opacity, 0, 1) ||
      !layer.assetVersionId ||
      !layer.bibleVersionId
    )
      throw new Error('COMIC_IMAGE_LAYER_INVALID');
  }
}
export function panelCommand(document: ComicDocument, command: PanelCommand) {
  const d = structuredClone(document),
    containers = comicContainers(d);
  const find = (id: string) => {
    for (const container of containers) {
      const panel = container.panels.find((p) => p.id === id);
      if (panel) return { container, panel };
    }
    throw new Error('COMIC_PANEL_NOT_FOUND');
  };
  if (command.type === 'resize') {
    const { panel } = find(command.panelId);
    Object.assign(panel, {
      x: command.x,
      y: command.y,
      width: command.width,
      height: command.height,
    });
  } else if (command.type === 'reorder') {
    const container = containers.find((c) => c.id === command.containerId);
    if (
      !container ||
      command.panelIds.length !== container.panels.length ||
      new Set(command.panelIds).size !== container.panels.length ||
      command.panelIds.some((id) => !container.panels.some((p) => p.id === id))
    )
      throw new Error('COMIC_ORDER_INVALID');
    for (const p of container.panels) p.order = command.panelIds.indexOf(p.id);
  } else if (command.type === 'split') {
    if (
      !['x', 'y'].includes(command.axis) ||
      !Number.isFinite(command.ratio) ||
      command.ratio < 0.1 ||
      command.ratio > 0.9
    )
      throw new Error('COMIC_SPLIT_INVALID');
    const { container, panel } = find(command.panelId),
      other = { ...panel, id: command.newPanelId, order: panel.order + 1 };
    for (const p of container.panels) if (p.order > panel.order) p.order++;
    if (command.axis === 'x') {
      panel.width *= command.ratio;
      other.x = panel.x + panel.width;
      other.width -= panel.width;
    } else {
      panel.height *= command.ratio;
      other.y = panel.y + panel.height;
      other.height -= panel.height;
    }
    container.panels.push(other);
  } else if (command.type === 'merge') {
    const target = find(command.targetId),
      source = find(command.sourceId);
    if (target.container !== source.container || target.panel === source.panel)
      throw new Error('COMIC_MERGE_INVALID');
    const p = target.panel,
      s = source.panel,
      right = Math.max(p.x + p.width, s.x + s.width),
      bottom = Math.max(p.y + p.height, s.y + s.height);
    p.x = Math.min(p.x, s.x);
    p.y = Math.min(p.y, s.y);
    p.width = right - p.x;
    p.height = bottom - p.y;
    p.notes = [p.notes, s.notes].filter(Boolean).join('\n');
    for (const mapping of d.panelSources ?? [])
      if (mapping.panelId === s.id) mapping.panelId = p.id;
    for (const layer of d.languageLayers ?? [])
      for (const o of layer.objects)
        if (o.panelId === s.id) {
          o.x += s.x - p.x;
          o.y += s.y - p.y;
          o.panelId = p.id;
        }
    target.container.panels = target.container.panels.filter((p) => p.id !== s.id);
    for (const layer of d.imageLayers) if (layer.panelId === s.id) layer.panelId = p.id;
    target.container.panels.sort((a, b) => a.order - b.order).forEach((p, i) => (p.order = i));
  } else if (command.type === 'grid') {
    const container = containers.find((c) => c.id === command.containerId);
    if (
      !container ||
      !Number.isInteger(command.rows) ||
      !Number.isInteger(command.columns) ||
      command.rows < 1 ||
      command.columns < 1 ||
      command.rows * command.columns > 100 ||
      !Number.isFinite(command.gap) ||
      command.gap < 0
    )
      throw new Error('COMIC_GRID_INVALID');
    const count = command.rows * command.columns;
    if (container.panels.length && container.panels.length !== count)
      throw new Error('COMIC_GRID_WOULD_DROP_PANELS');
    if (!container.panels.length) {
      if (command.newPanelIds.length !== count) throw new Error('COMIC_GRID_IDS_REQUIRED');
      container.panels = command.newPanelIds.map((id, i) => ({
        id,
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        order: i,
        notes: '',
      }));
    }
    const width =
        (container.width - 2 * container.safe - command.gap * (command.columns - 1)) /
        command.columns,
      height =
        (container.height - 2 * container.safe - command.gap * (command.rows - 1)) / command.rows;
    container.panels
      .sort((a, b) => a.order - b.order)
      .forEach((p, i) =>
        Object.assign(p, {
          x: container.safe + (i % command.columns) * (width + command.gap),
          y: container.safe + Math.floor(i / command.columns) * (height + command.gap),
          width,
          height,
        }),
      );
  } else throw new Error('COMIC_COMMAND_INVALID');
  validateComic(d);
  return d;
}
export function comicIssues(d: ComicDocument) {
  return [
    ...letteringIssues(d),
    ...comicContainers(d).flatMap((c) =>
      c.panels
        .filter(
          (p) =>
            p.x < c.safe ||
            p.y < c.safe ||
            p.x + p.width > c.width - c.safe ||
            p.y + p.height > c.height - c.safe,
        )
        .map((p) => ({ panelId: p.id, code: 'SAFE_ZONE_OVERFLOW' })),
    ),
  ];
}
export function comicReadingOrder(d: ComicDocument) {
  return comicContainers(d).flatMap((c) =>
    [...c.panels]
      .sort((a, b) => a.order - b.order)
      .map((p) => ({ containerId: c.id, panelId: p.id, y: p.y })),
  );
}
