import { createHash } from 'node:crypto';
import {
  screenplayBlockTypes,
  validateScreenplay,
  type ScreenplayNode,
} from '@vega/domain/screenplay';
export interface ImportBlock {
  id: string;
  parentId: string | null;
  type: string;
  text: string;
  source: { start: number; end: number; page: number | null; bbox: number[] | null };
  confidence: number;
  extensions: Record<string, unknown>;
}
export interface ImportIssue {
  id: string;
  blockId: string | null;
  code: string;
  required: boolean;
}
export interface ImportResult {
  parserVersion: string;
  sourceText: string;
  extractedTextHash: string;
  blocks: ImportBlock[];
  issues: ImportIssue[];
  unsupported: string[];
}
export interface ImportParser {
  parse(format: string, bytes: Buffer, encoding: string): Promise<ImportResult>;
  sourcePage?(bytes: Buffer, page: number): Promise<string>;
}
export const importHash = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
export function validateImportTree(blocks: ImportBlock[]) {
  const visit = (b: ImportBlock): ScreenplayNode => ({
    type: b.type,
    attrs: {
      id: b.id,
      extension: typeof b.extensions.extension === 'string' ? b.extensions.extension : 'none',
      hidden: b.type === 'hidden_note' || b.extensions.hidden === true,
      customName:
        b.type === 'custom'
          ? String(b.extensions.fountainKind ?? b.extensions.fdxType ?? 'Imported')
          : null,
    },
    content: ['dual_dialogue', 'dialogue_group'].includes(b.type)
      ? blocks.filter((c) => c.parentId === b.id).map(visit)
      : b.text
        ? [{ type: 'text', text: b.text }]
        : [],
  });
  if (
    blocks.some(
      (b) =>
        !['dual_dialogue', 'dialogue_group'].includes(b.type) &&
        blocks.some((c) => c.parentId === b.id),
    )
  )
    throw new Error('IMPORT_TYPED_TREE_INVALID');
  validateScreenplay({
    schemaVersion: 1,
    type: 'doc',
    content: blocks.filter((b) => b.parentId === null).map(visit),
  });
}
export function validateImport(result: ImportResult) {
  const fail = () => {
    throw new Error('IMPORT_RESULT_INVALID');
  };
  if (
    !result ||
    !result.parserVersion ||
    result.parserVersion.length > 100 ||
    typeof result.sourceText !== 'string' ||
    result.sourceText.length > 1000000 ||
    result.extractedTextHash !== importHash(result.sourceText) ||
    !Array.isArray(result.blocks) ||
    !result.blocks.length ||
    result.blocks.length > 9999 ||
    !Array.isArray(result.issues) ||
    result.issues.length > 10000 ||
    !Array.isArray(result.unsupported) ||
    result.unsupported.some((v) => typeof v !== 'string' || v.length > 1000)
  )
    fail();
  const ids = new Set<string>();
  for (const b of result.blocks) {
    if (
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(b.id) ||
      ids.has(b.id) ||
      !(screenplayBlockTypes as readonly string[]).includes(b.type) ||
      typeof b.text !== 'string' ||
      b.text.length > 100000 ||
      !Number.isFinite(b.confidence) ||
      b.confidence < 0 ||
      b.confidence > 1 ||
      !b.source ||
      !Number.isInteger(b.source.start) ||
      !Number.isInteger(b.source.end) ||
      b.source.start < 0 ||
      b.source.end < b.source.start ||
      b.source.end > result.sourceText.length ||
      !(b.source.page === null || (Number.isInteger(b.source.page) && b.source.page > 0)) ||
      !(
        b.source.bbox === null ||
        (Array.isArray(b.source.bbox) &&
          b.source.bbox.length === 4 &&
          b.source.bbox.every(Number.isFinite))
      ) ||
      !b.extensions ||
      typeof b.extensions !== 'object' ||
      Array.isArray(b.extensions)
    )
      fail();
    if (b.parentId !== null && !ids.has(b.parentId)) fail();
    ids.add(b.id);
  }
  const issueIds = new Set<string>();
  const requiredBlocks = new Set<string>();
  for (const issue of result.issues) {
    if (
      !issue.id ||
      issueIds.has(issue.id) ||
      typeof issue.code !== 'string' ||
      typeof issue.required !== 'boolean' ||
      (issue.blockId !== null && !ids.has(issue.blockId))
    )
      fail();
    issueIds.add(issue.id);
    if (issue.required && issue.blockId) requiredBlocks.add(issue.blockId);
  }
  if (result.blocks.some((b) => b.confidence < 0.85 && !requiredBlocks.has(b.id))) fail();
}
