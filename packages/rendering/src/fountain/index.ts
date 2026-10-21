export interface FountainBlock {
  id: string;
  parentId: string | null;
  type: string;
  text: string;
  extensions: Record<string, unknown>;
}
export function escapeFountain(value: string) {
  return value.replace(/[\\*_[\]]/g, '\\$&');
}
export function exportFountain(blocks: FountainBlock[]) {
  const unsupported: string[] = [],
    roots = blocks.filter((b) => b.parentId === null);
  const children = (id: string) => blocks.filter((b) => b.parentId === id);
  const text = (b: FountainBlock) => {
    const runs = b.extensions.runs as { text: string; marks: string[] }[] | undefined;
    if (runs && runs.map((r) => r.text).join('') === b.text)
      return runs
        .map((r) => {
          const marks = r.marks,
            marker = marks.includes('strong')
              ? marks.includes('em')
                ? '***'
                : '**'
              : marks.includes('em')
                ? '*'
                : '';
          const underline = marks.includes('underline') ? '_' : '';
          return underline + marker + escapeFountain(r.text) + marker + underline;
        })
        .join('');
    return escapeFountain(b.text);
  };
  const leaf = (b: FountainBlock): string => {
    const e = b.extensions,
      t = text(b);
    switch (b.type) {
      case 'scene_heading':
        return '.' + t + (e.sceneNumber ? ' #' + String(e.sceneNumber) + '#' : '');
      case 'action':
        return e.centered ? '> ' + t + ' <' : '!' + t;
      case 'character':
        return (
          '@' + t + (e.extension && e.extension !== 'none' ? ' (' + String(e.extension) + ')' : '')
        );
      case 'dialogue':
      case 'parenthetical':
        return t;
      case 'transition':
        return '>' + t;
      case 'sequence_heading':
        return '#'.repeat(Math.min(6, Math.max(1, Number(e.sectionDepth) || 1))) + ' ' + t;
      case 'note':
        return e.fountainKind === 'synopsis' ? '= ' + b.text : '[[' + b.text + ']]';
      case 'hidden_note':
        return '/*' + b.text + '*/';
      case 'custom':
        if (e.fountainKind === 'title') return b.text;
        if (e.fountainKind === 'page_break') return '===';
        if (e.fountainKind === 'lyric') return '~' + t;
    }
    unsupported.push(b.type);
    return '!' + t;
  };
  const paragraphs: string[] = [];
  for (let i = 0; i < roots.length; i++) {
    const b = roots[i]!;
    if (b.type === 'dual_dialogue') {
      const groups = children(b.id);
      if (groups.length !== 2) throw new Error('DUAL_DIALOGUE_INVALID');
      groups.forEach((g, index) => {
        const rows = children(g.id);
        paragraphs.push(
          rows.map((r, j) => leaf(r) + (index === 1 && j === 0 ? ' ^' : '')).join('\n'),
        );
      });
    } else if (b.type === 'character') {
      const rows = [leaf(b)];
      while (roots[i + 1] && ['dialogue', 'parenthetical'].includes(roots[i + 1]!.type))
        rows.push(leaf(roots[++i]!));
      paragraphs.push(rows.join('\n'));
    } else paragraphs.push(leaf(b));
  }
  return { text: paragraphs.join('\n\n') + '\n', unsupported: [...new Set(unsupported)] };
}
