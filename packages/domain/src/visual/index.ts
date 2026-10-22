export interface VisualBible {
  schemaVersion: 1;
  title: string;
  style: string;
  palette: string[];
  forbidden: string[];
  characters: { id: string; name: string; traits: string[]; forbidden: string[] }[];
  boards: {
    id: string;
    title: string;
    refs: {
      assetVersionId: string;
      licenseVersionId: string | null;
      role: 'character' | 'space' | 'style';
      alt: string;
    }[];
  }[];
  canonSnapshotId: string | null;
}
export function validateBible(d: VisualBible) {
  const text = (s: unknown) => typeof s === 'string' && s.trim().length > 0 && s.length <= 2000;
  if (
    d.schemaVersion !== 1 ||
    !text(d.title) ||
    !text(d.style) ||
    !Array.isArray(d.palette) ||
    !d.palette.length ||
    d.palette.length > 30 ||
    d.palette.some((s) => !/^#[a-f0-9]{6}$/i.test(s)) ||
    !Array.isArray(d.forbidden) ||
    d.forbidden.length > 100 ||
    d.forbidden.some((s) => !text(s)) ||
    !Array.isArray(d.characters) ||
    d.characters.length > 100 ||
    !Array.isArray(d.boards) ||
    d.boards.length > 30
  )
    throw new Error('VISUAL_BIBLE_INVALID');
  const ids = new Set<string>();
  for (const char of d.characters) {
    if (
      ids.has(char.id) ||
      !text(char.name) ||
      !Array.isArray(char.traits) ||
      !Array.isArray(char.forbidden) ||
      char.traits.length > 100 ||
      char.forbidden.length > 100 ||
      [...char.traits, ...char.forbidden].some((s) => !text(s))
    )
      throw new Error('VISUAL_CHARACTER_INVALID');
    ids.add(char.id);
  }
  for (const board of d.boards) {
    if (
      ids.has(board.id) ||
      !text(board.title) ||
      !Array.isArray(board.refs) ||
      board.refs.length > 100
    )
      throw new Error('VISUAL_BOARD_INVALID');
    ids.add(board.id);
    for (const r of board.refs)
      if (
        !text(r.assetVersionId) ||
        !text(r.alt) ||
        !['character', 'space', 'style'].includes(r.role)
      )
        throw new Error('VISUAL_REF_INVALID');
  }
}
