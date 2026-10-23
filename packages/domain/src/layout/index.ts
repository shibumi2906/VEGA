import type { VersionRef } from '../adaptations/index.js';
export interface ParagraphStyle {
  id: string;
  name: string;
  characterStyleId: string;
  fontSizePt: number;
  lineHeight: number;
  spaceAfterPt: number;
  align: 'start' | 'center' | 'end' | 'justify';
  widows: number;
  orphans: number;
}
export interface CharacterStyle {
  id: string;
  name: string;
  bold: boolean;
  italic: boolean;
  color: string;
}
export interface ObjectStyle {
  id: string;
  name: string;
  borderMm: number;
  stroke: string;
  fill: string;
}
export interface LayoutBlock {
  noteForBlockId?: string;
  id: string;
  source: Extract<VersionRef, { kind: 'revision' }>;
  role: 'heading' | 'paragraph' | 'note';
  paragraphStyleId: string;
  translationTargetId: string | null;
}
export interface LayoutStory {
  id: string;
  blocks: LayoutBlock[];
}
export interface LayoutFrame {
  id: string;
  kind: 'text' | 'image' | 'toc';
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
  wrap: 'none' | 'around';
  objectStyleId: string;
  storyId: string | null;
  nextFrameId: string | null;
  assetVersionId: string | null;
}
export interface LayoutPage {
  id: string;
  masterId: string;
  frames: LayoutFrame[];
}
export interface LayoutSpread {
  id: string;
  locked: boolean;
  pages: LayoutPage[];
}
export interface LayoutDocument {
  schemaVersion: 1;
  title: string;
  unit: 'mm';
  locale: string;
  size: { width: number; height: number; bleed: number; safe: number };
  grid: { step: number };
  guides: { axis: 'x' | 'y'; position: number }[];
  masters: { id: string; name: string; header: string; footer: string }[];
  styles: { paragraph: ParagraphStyle[]; character: CharacterStyle[]; object: ObjectStyle[] };
  stories: LayoutStory[];
  spreads: LayoutSpread[];
}
const uuid = (v: unknown) =>
  typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const number = (v: number, min: number, max: number) => {
  if (!Number.isFinite(v) || v < min || v > max) throw new Error('LAYOUT_DIMENSION_INVALID');
};
const list = (v: unknown, max: number) => {
  if (!Array.isArray(v) || v.length > max) throw new Error('LAYOUT_COLLECTION_INVALID');
};
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.length > max) throw new Error('LAYOUT_TEXT_INVALID');
};
export function millimeters(value: number, unit: 'mm' | 'pt' | 'in') {
  number(value, -10000, 10000);
  if (!['mm', 'pt', 'in'].includes(unit)) throw new Error('LAYOUT_UNIT_INVALID');
  return unit === 'in' ? value * 25.4 : unit === 'pt' ? (value * 25.4) / 72 : value;
}
export function validateLayout(d: LayoutDocument) {
  if (!d || d.schemaVersion !== 1 || d.unit !== 'mm') throw new Error('LAYOUT_SCHEMA_INVALID');
  text(d.title, 300);
  if (!d.title.trim()) throw new Error('LAYOUT_TITLE_REQUIRED');
  try {
    if (Intl.getCanonicalLocales(d.locale)[0] !== d.locale) throw new Error();
  } catch {
    throw new Error('LAYOUT_LOCALE_INVALID');
  }
  number(d.size.width, 30, 1000);
  number(d.size.height, 30, 1000);
  number(d.size.bleed, 0, 30);
  number(d.size.safe, 0, Math.min(d.size.width, d.size.height) / 3);
  number(d.grid.step, 0.1, 100);
  list(d.guides, 100);
  for (const g of d.guides) {
    if (!['x', 'y'].includes(g.axis)) throw new Error('LAYOUT_GUIDE_INVALID');
    number(g.position, 0, g.axis === 'x' ? d.size.width : d.size.height);
  }
  list(d.masters, 20);
  list(d.styles.paragraph, 100);
  list(d.styles.character, 100);
  list(d.styles.object, 100);
  list(d.stories, 100);
  list(d.spreads, 200);
  const ids = new Set<string>(),
    id = (v: string) => {
      if (!uuid(v) || ids.has(v)) throw new Error('LAYOUT_ID_INVALID');
      ids.add(v);
    };
  for (const m of d.masters) {
    id(m.id);
    text(m.name, 100);
    text(m.header, 300);
    text(m.footer, 300);
  }
  for (const s of d.styles.character) {
    id(s.id);
    text(s.name, 100);
    if (
      typeof s.bold !== 'boolean' ||
      typeof s.italic !== 'boolean' ||
      !/^#[0-9a-f]{6}$/i.test(s.color)
    )
      throw new Error('LAYOUT_CHARACTER_STYLE_INVALID');
  }
  for (const s of d.styles.paragraph) {
    id(s.id);
    text(s.name, 100);
    if (
      !d.styles.character.some((c) => c.id === s.characterStyleId) ||
      !['start', 'center', 'end', 'justify'].includes(s.align)
    )
      throw new Error('LAYOUT_PARAGRAPH_STYLE_INVALID');
    number(s.fontSizePt, 6, 72);
    number(s.lineHeight, 1, 3);
    number(s.spaceAfterPt, 0, 72);
    for (const n of [s.widows, s.orphans])
      if (!Number.isInteger(n) || n < 2 || n > 10) throw new Error('LAYOUT_WIDOW_ORPHAN_INVALID');
  }
  for (const s of d.styles.object) {
    id(s.id);
    text(s.name, 100);
    number(s.borderMm, 0, 10);
    for (const color of [s.stroke, s.fill])
      if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('LAYOUT_OBJECT_STYLE_INVALID');
  }
  for (const s of d.stories) {
    id(s.id);
    list(s.blocks, 1000);
    for (const b of s.blocks) {
      id(b.id);
      if (
        !['heading', 'paragraph', 'note'].includes(b.role) ||
        !d.styles.paragraph.some((p) => p.id === b.paragraphStyleId) ||
        b.source.kind !== 'revision' ||
        Object.keys(b.source).sort().join(',') !==
          'branchId,kind,nodeId,projectId,revisionId,workId' ||
        Object.entries(b.source).some(([k, v]) => k !== 'kind' && !uuid(v)) ||
        (b.translationTargetId !== null && !uuid(b.translationTargetId))
      )
        throw new Error('LAYOUT_CONTENT_REF_INVALID');
    }
  }
  const frames: LayoutFrame[] = [];
  for (const s of d.spreads) {
    id(s.id);
    if (typeof s.locked !== 'boolean') throw new Error('LAYOUT_LOCK_INVALID');
    list(s.pages, 2);
    if (!s.pages.length) throw new Error('LAYOUT_PAGE_REQUIRED');
    for (const p of s.pages) {
      id(p.id);
      if (!d.masters.some((m) => m.id === p.masterId)) throw new Error('LAYOUT_MASTER_INVALID');
      list(p.frames, 200);
      for (const f of p.frames) {
        id(f.id);
        if (
          !['text', 'image', 'toc'].includes(f.kind) ||
          !['none', 'around'].includes(f.wrap) ||
          !d.styles.object.some((o) => o.id === f.objectStyleId) ||
          !Number.isInteger(f.z)
        )
          throw new Error('LAYOUT_FRAME_INVALID');
        number(f.x, -d.size.bleed, d.size.width);
        number(f.y, -d.size.bleed, d.size.height);
        number(f.width, 1, d.size.width + 2 * d.size.bleed);
        number(f.height, 1, d.size.height + 2 * d.size.bleed);
        if (
          f.x + f.width > d.size.width + d.size.bleed ||
          f.y + f.height > d.size.height + d.size.bleed
        )
          throw new Error('LAYOUT_FRAME_OUTSIDE_BLEED');
        if (f.kind === 'text') {
          if (!d.stories.some((s) => s.id === f.storyId) || f.assetVersionId !== null)
            throw new Error('LAYOUT_STORY_INVALID');
        } else if (
          f.storyId !== null ||
          f.nextFrameId !== null ||
          (f.kind === 'image' ? !uuid(f.assetVersionId) : f.assetVersionId !== null)
        )
          throw new Error('LAYOUT_FRAME_CONTENT_INVALID');
        frames.push(f);
      }
    }
  }
  for (const f of frames) {
    if (
      f.nextFrameId &&
      !frames.some((n) => n.id === f.nextFrameId && n.kind === 'text' && n.storyId === f.storyId)
    )
      throw new Error('LAYOUT_FLOW_REF_INVALID');
    const seen = new Set<string>();
    let n: LayoutFrame | undefined = f;
    while (n) {
      if (seen.has(n.id)) throw new Error('LAYOUT_FLOW_CYCLE');
      seen.add(n.id);
      n = frames.find((v) => v.id === n!.nextFrameId);
    }
  }
  for (const story of d.stories) {
    const linked = frames.filter((f) => f.storyId === story.id);
    if (
      linked.length &&
      linked.filter((f) => !frames.some((n) => n.nextFrameId === f.id)).length !== 1
    )
      throw new Error('LAYOUT_FLOW_HEAD_INVALID');
    for (const f of linked)
      if (frames.filter((n) => n.nextFrameId === f.id).length > 1)
        throw new Error('LAYOUT_FLOW_MERGE_INVALID');
  }
}
export function layoutTemplate(id: () => string): LayoutDocument {
  const master = id(),
    character = id(),
    paragraph = id(),
    object = id();
  return {
    schemaVersion: 1,
    title: 'Новый макет',
    unit: 'mm',
    locale: 'ru',
    size: { width: 148, height: 210, bleed: 3, safe: 10 },
    grid: { step: 5 },
    guides: [],
    masters: [{ id: master, name: 'Основная страница', header: '', footer: '{page}' }],
    styles: {
      character: [
        { id: character, name: 'Основной', bold: false, italic: false, color: '#000000' },
      ],
      paragraph: [
        {
          id: paragraph,
          name: 'Основной абзац',
          characterStyleId: character,
          fontSizePt: 12,
          lineHeight: 1.5,
          spaceAfterPt: 6,
          align: 'start',
          widows: 2,
          orphans: 2,
        },
      ],
      object: [
        { id: object, name: 'Без обводки', borderMm: 0, stroke: '#000000', fill: '#ffffff' },
      ],
    },
    stories: [],
    spreads: [{ id: id(), locked: false, pages: [{ id: id(), masterId: master, frames: [] }] }],
  };
}
