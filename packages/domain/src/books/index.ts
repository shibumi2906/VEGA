import { canonicalJson, contentHash, validateSnapshot, type SnapshotNode } from '../works/index.js';
export const bookTypes = [
  'book',
  'series',
  'volume',
  'part',
  'chapter',
  'prose_scene',
  'paragraph',
  'outline',
  'front_matter',
  'back_matter',
  'footnote',
  'table',
  'illustration',
  'bibliography',
] as const;
export interface BookStyle {
  language: string;
  style: string;
  pov: 'first' | 'third_limited' | 'omniscient';
  tense: 'past' | 'present';
  font: string;
  fontSize: number;
}
export function validateBook(nodes: SnapshotNode[]) {
  validateSnapshot(nodes);
  const root = nodes.find((n) => n.kind === 'root')!;
  const style = root.data.style as BookStyle;
  if (
    root.data.type !== 'book' ||
    !style ||
    !style.language?.trim() ||
    !style.style?.trim() ||
    !['first', 'third_limited', 'omniscient'].includes(style.pov) ||
    !['past', 'present'].includes(style.tense) ||
    !['DroidSansMono', 'NotoNaskhArabic'].includes(style.font) ||
    !Number.isFinite(style.fontSize) ||
    style.fontSize < 8 ||
    style.fontSize > 32
  )
    throw new Error('BOOK_STYLE_INVALID');
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (!bookTypes.includes(n.data.type as (typeof bookTypes)[number]) && n.kind !== 'comment')
      throw new Error('BOOK_NODE_INVALID');
    if (n.data.type === 'chapter' && n.kind !== 'scene') throw new Error('BOOK_CHAPTER_INVALID');
    if (n.data.type === 'table') {
      const rows = n.data.rows as string[][];
      if (
        !Array.isArray(rows) ||
        !rows.length ||
        rows.length > 500 ||
        !rows.every(
          (r) =>
            Array.isArray(r) &&
            r.length === rows[0]!.length &&
            r.length > 0 &&
            r.length <= 20 &&
            r.every((c) => typeof c === 'string' && c.length <= 10000),
        )
      )
        throw new Error('BOOK_TABLE_INVALID');
    }
    if (
      n.data.type === 'illustration' &&
      (!n.data.alt || typeof n.data.assetVersionId !== 'string')
    )
      throw new Error('BOOK_ILLUSTRATION_INVALID');
    for (const key of ['noteIds', 'commentIds']) {
      const refs = n.data[key];
      if (
        refs !== undefined &&
        (!Array.isArray(refs) || refs.some((id) => typeof id !== 'string' || !ids.has(id)))
      )
        throw new Error('BOOK_LINK_INVALID');
    }
  }
}
export function chapterNodes(nodes: SnapshotNode[], id: string) {
  if (!nodes.some((n) => n.id === id && n.data.type === 'chapter'))
    throw new Error('BOOK_CHAPTER_NOT_FOUND');
  const ids = new Set([id]);
  for (let changed = true; changed;) {
    changed = false;
    for (const n of nodes)
      if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) {
        ids.add(n.id);
        changed = true;
      }
  }
  return nodes.filter((n) => ids.has(n.id));
}
export const chapterHash = (nodes: SnapshotNode[], id: string) =>
  contentHash(canonicalJson(chapterNodes(nodes, id).sort((a, b) => a.id.localeCompare(b.id))));
