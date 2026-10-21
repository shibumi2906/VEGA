import type { FountainBlock } from '../fountain/index.js';
const xml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
  );
const attributes = (value: Record<string, unknown>) =>
  Object.entries(value)
    .map(([k, v]) => {
      if (!/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(k)) throw new Error('FDX_ATTRIBUTE_INVALID');
      return ' ' + k + '="' + xml(String(v)) + '"';
    })
    .join('');
const types: Record<string, string> = {
  scene_heading: 'Scene Heading',
  action: 'Action',
  character: 'Character',
  dialogue: 'Dialogue',
  parenthetical: 'Parenthetical',
  transition: 'Transition',
  shot: 'Shot',
  custom: 'General',
  act_heading: 'Act',
};
export function exportFdx(blocks: FountainBlock[]) {
  let count = 0;
  const tree = (value: unknown, depth = 0): string => {
    const n = value as {
      tag: string;
      attributes: Record<string, unknown>;
      text: string;
      tail: string;
      children: unknown[];
    };
    if (
      ++count > 100000 ||
      depth > 64 ||
      !n ||
      !/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(n.tag) ||
      !Array.isArray(n.children)
    )
      throw new Error('FDX_EXTENSION_INVALID');
    return (
      '<' +
      n.tag +
      attributes(n.attributes) +
      '>' +
      xml(n.text) +
      n.children.map((c) => tree(c, depth + 1)).join('') +
      '</' +
      n.tag +
      '>' +
      xml(n.tail)
    );
  };
  const unsupported: string[] = [],
    children = (id: string) => blocks.filter((b) => b.parentId === id);
  const paragraph = (b: FountainBlock): string => {
    if (b.type === 'dual_dialogue')
      return (
        '<Paragraph><DualDialogue>' +
        children(b.id)
          .map((g) => children(g.id).map(paragraph).join(''))
          .join('') +
        '</DualDialogue></Paragraph>'
      );
    const e = b.extensions,
      attrs = {
        ...((e.fdxAttributes as Record<string, unknown>) ?? {}),
        Type: b.type === 'custom' && e.fdxType ? String(e.fdxType) : (types[b.type] ?? 'General'),
        ...(e.sceneNumber ? { Number: e.sceneNumber } : {}),
      };
    if (!types[b.type]) unsupported.push('block:' + b.type);
    const runs = e.fdxTextRuns as
      { text: string; attributes: Record<string, unknown> }[] | undefined;
    const body =
      runs && runs.map((r) => r.text).join('') === b.text
        ? runs
            .map((r) => '<Text' + attributes(r.attributes) + '>' + xml(r.text) + '</Text>')
            .join('')
        : '<Text>' + xml(b.text) + '</Text>';
    if (e.fdxChildren && JSON.stringify(e.fdxChildren) !== '[]')
      unsupported.push('retained-paragraph-xml:' + b.id);
    if (e.fdxContentXml) {
      unsupported.push('retained-content-xml:' + b.id);
      return tree(e.fdxContentXml);
    }
    return (
      '<Paragraph' +
      attributes(attrs) +
      '>' +
      body +
      ((e.fdxChildren as unknown[] | undefined) ?? []).map((v) => tree(v)).join('') +
      '</Paragraph>'
    );
  };
  if (
    blocks[0]?.extensions.fdxRootChildren &&
    JSON.stringify(blocks[0].extensions.fdxRootChildren) !== '[]'
  )
    unsupported.push('retained-root-xml');
  return {
    xml:
      '<?xml version="1.0" encoding="UTF-8"?>\n<FinalDraft' +
      attributes(
        (blocks[0]?.extensions.fdxRootAttributes as Record<string, unknown>) ?? {
          DocumentType: 'Script',
          Template: 'No',
          Version: '3',
        },
      ) +
      '><Content>' +
      blocks
        .filter((b) => b.parentId === null)
        .map(paragraph)
        .join('') +
      '</Content>' +
      ((blocks[0]?.extensions.fdxRootChildren as unknown[] | undefined) ?? [])
        .map((v) => tree(v))
        .join('') +
      '</FinalDraft>',
    unsupported,
  };
}
