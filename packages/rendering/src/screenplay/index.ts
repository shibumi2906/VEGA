import { scriptBlockType, orderedBlocks, type ScriptBlock } from '@vega/domain/screenplay';
export * from './production.js';
export const screenplayProfile = {
  id: 'vega-screenplay-letter-v1',
  renderer: 1,
  font: 'DroidSansMono',
  fontSizePt: 12,
  lineHeightPt: 12,
  columns: 60,
  rows: 54,
  pageWidthPt: 612,
  pageHeightPt: 792,
  marginPt: 72,
} as const;
export interface ScriptLine {
  nodeId: string;
  from: number;
  to: number;
  text: string;
  indent: number;
  type: string;
  key: string;
}
export interface ScriptPage {
  label: string;
  lines: ScriptLine[];
}
export function screenplayLines(nodes: ScriptBlock[], includeHidden = false): ScriptLine[] {
  const lines: ScriptLine[] = [];
  for (const node of orderedBlocks(nodes)) {
    const type = scriptBlockType(node);
    if (!includeHidden && (type === 'hidden_note' || node.data.hidden === true)) continue;
    const indent =
        type === 'character'
          ? 20
          : type === 'dialogue' || type === 'parenthetical'
            ? 16
            : type === 'transition'
              ? 35
              : 0,
      columns = type === 'dialogue' || type === 'parenthetical' ? 32 : 60 - indent;
    const text = node.text ?? '';
    let from = 0,
      to = 0,
      line = '',
      width = 0;
    const push = () => {
      lines.push({
        nodeId: node.id,
        from,
        to,
        text: line,
        indent,
        type,
        key: node.id + ':' + from,
      });
      from = to;
      line = '';
      width = 0;
    };
    for (const char of text) {
      if (char === '\f') {
        if (line) push();
        lines.push({
          nodeId: node.id,
          from: to,
          to: to + 1,
          text: '\f',
          indent: 0,
          type: 'page_break',
          key: node.id + ':' + to,
        });
        to++;
        from = to;
        continue;
      }
      const cell = char === '\t' ? 4 : 1;
      if (width + cell > columns && line) push();
      line += char;
      to += char.length;
      width += cell;
      if (char === '\n') push();
    }
    if (line || text.length === 0) push();
  }
  return lines;
}
export function paginateScreenplay(
  nodes: ScriptBlock[],
  includeHidden = false,
  rows: number = screenplayProfile.rows,
): ScriptPage[] {
  const pages: ScriptPage[] = [{ label: '1', lines: [] }];
  for (const line of screenplayLines(nodes, includeHidden)) {
    if (line.type === 'page_break') {
      pages.at(-1)!.lines.push(line);
      pages.push({ label: String(pages.length + 1), lines: [] });
      continue;
    }
    if (pages.at(-1)!.lines.filter((l) => l.type !== 'page_break').length === rows)
      pages.push({ label: String(pages.length + 1), lines: [] });
    pages.at(-1)!.lines.push(line);
  }
  return pages;
}
export function locatePage(pages: ScriptPage[], nodeId: string, offset: number) {
  return pages.findIndex((p) =>
    p.lines.some((l) => l.nodeId === nodeId && offset >= l.from && offset <= l.to),
  );
}
export * from '../fountain/index.js';
export * from '../fdx/index.js';
