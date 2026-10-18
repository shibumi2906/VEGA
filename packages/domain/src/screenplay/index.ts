export const screenplayBlockTypes = [
  'act_heading',
  'sequence_heading',
  'scene_heading',
  'action',
  'character',
  'dialogue',
  'parenthetical',
  'transition',
  'shot',
  'montage',
  'note',
  'hidden_note',
  'custom',
  'dual_dialogue',
  'dialogue_group',
] as const;
export type ScreenplayBlockType = (typeof screenplayBlockTypes)[number];
export const dialogueExtensions = ['none', 'V.O.', 'O.S.', "CONT'D"] as const;
export interface ScreenplayNode {
  type: string;
  attrs?: { id: string; extension: string; hidden: boolean; customName: string | null };
  text?: string;
  marks?: { type: string }[];
  content?: ScreenplayNode[];
}
export interface ScreenplayDocument {
  schemaVersion: 1;
  type: 'doc';
  content: ScreenplayNode[];
}
export function screenplayBlock(type: ScreenplayBlockType, text = ''): ScreenplayNode {
  const attrs = {
    id: crypto.randomUUID(),
    extension: 'none',
    hidden: false,
    customName: type === 'custom' ? 'Custom' : null,
  };
  if (type === 'dual_dialogue')
    return {
      type,
      attrs,
      content: [1, 2].map(() => ({
        type: 'dialogue_group',
        attrs: { ...attrs, id: crypto.randomUUID() },
        content: [screenplayBlock('character', 'NAME'), screenplayBlock('dialogue', 'Dialogue')],
      })),
    };
  return { type, attrs, content: text ? [{ type: 'text', text }] : [] };
}
export function validateScreenplay(doc: ScreenplayDocument): void {
  if (
    !doc ||
    doc.schemaVersion !== 1 ||
    doc.type !== 'doc' ||
    !Array.isArray(doc.content) ||
    !doc.content.length
  )
    throw new Error('SCREENPLAY_INVALID');
  const ids = new Set<string>();
  let count = 0,
    size = 0;
  const visit = (node: ScreenplayNode, parent: string) => {
    if (++count > 10000) throw new Error('SCREENPLAY_LIMIT');
    if (node.type === 'text') {
      if (
        !node.text ||
        node.content ||
        ![
          'act_heading',
          'sequence_heading',
          'scene_heading',
          'action',
          'character',
          'dialogue',
          'parenthetical',
          'transition',
          'shot',
          'montage',
          'note',
          'hidden_note',
          'custom',
        ].includes(parent) ||
        node.marks?.some((m) => !['strong', 'em'].includes(m.type))
      )
        throw new Error('SCREENPLAY_TEXT_INVALID');
      size += node.text.length;
      if (size > 1000000) throw new Error('SCREENPLAY_LIMIT');
      return;
    }
    if (
      !(screenplayBlockTypes as readonly string[]).includes(node.type) ||
      !node.attrs ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(node.attrs.id) ||
      ids.has(node.attrs.id) ||
      !(dialogueExtensions as readonly string[]).includes(node.attrs.extension) ||
      typeof node.attrs.hidden !== 'boolean' ||
      (node.attrs.customName !== null && typeof node.attrs.customName !== 'string')
    )
      throw new Error('SCREENPLAY_BLOCK_INVALID');
    ids.add(node.attrs.id);
    const children = node.content ?? [];
    if (
      node.type === 'dual_dialogue' &&
      (children.length !== 2 || children.some((n) => n.type !== 'dialogue_group'))
    )
      throw new Error('DUAL_DIALOGUE_INVALID');
    if (
      node.type === 'dialogue_group' &&
      (parent !== 'dual_dialogue' ||
        children[0]?.type !== 'character' ||
        children.length < 2 ||
        children.slice(1).some((n) => !['dialogue', 'parenthetical'].includes(n.type)))
    )
      throw new Error('DIALOGUE_GROUP_INVALID');
    if (
      !['dual_dialogue', 'dialogue_group'].includes(node.type) &&
      children.some((n) => n.type !== 'text')
    )
      throw new Error('SCREENPLAY_INLINE_REQUIRED');
    for (const child of children) visit(child, node.type);
  };
  for (const n of doc.content) {
    if (n.type === 'text' || n.type === 'dialogue_group')
      throw new Error('SCREENPLAY_ROOT_INVALID');
    visit(n, 'doc');
  }
}
export function parseScreenplay(json: string): ScreenplayDocument {
  const doc = JSON.parse(json) as ScreenplayDocument;
  validateScreenplay(doc);
  return doc;
}
export function serializeScreenplay(doc: ScreenplayDocument) {
  validateScreenplay(doc);
  return JSON.stringify(doc);
}
export function exportScreenplayText(doc: ScreenplayDocument) {
  validateScreenplay(doc);
  const lines: string[] = [];
  const visit = (n: ScreenplayNode) => {
    if (n.type === 'hidden_note' || n.attrs?.hidden) return;
    if (n.type === 'text') {
      lines.push(n.text!);
      return;
    }
    if (n.type === 'dual_dialogue' || n.type === 'dialogue_group') {
      for (const child of n.content ?? []) visit(child);
      return;
    }
    const text = (n.content ?? []).map((c) => c.text ?? '').join('');
    lines.push(
      text +
        (n.attrs?.extension && n.attrs.extension !== 'none' ? ' (' + n.attrs.extension + ')' : ''),
    );
  };
  for (const block of doc.content) visit(block);
  return lines.join('\n');
}
export * from './structure.js';
