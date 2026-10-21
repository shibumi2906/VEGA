import { orderedBlocks } from '@vega/domain/screenplay';
import { canonicalExport, type ExportDocument } from './exports.js';
export function exportText(document: ExportDocument) {
  return [
    document.profile.title,
    document.profile.author,
    ...orderedBlocks(document.nodes).map((n) => n.text ?? ''),
  ].join('\n');
}
export function rtfEscape(value: string) {
  let result = '';
  // RTF uses signed UTF-16 code units, including paired surrogates.
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i),
      c = value[i]!;
    result +=
      c === '\\' || c === '{' || c === '}'
        ? '\\' + c
        : c === '\n'
          ? '\\par\n'
          : c === '\r'
            ? ''
            : c === '\t'
              ? '\\tab '
              : code > 127
                ? '\\u' + (code > 32767 ? code - 65536 : code) + '?'
                : c;
  }
  return result;
}
export function renderText(format: string, document: ExportDocument): string {
  if (format === 'json') return canonicalExport(document);
  const text = exportText(document);
  if (format === 'txt') return text;
  if (format === 'rtf')
    return (
      '{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0{\\fonttbl{\\f0 Courier New;}}\\f0\\fs24 ' +
      rtfEscape(text) +
      '}'
    );
  throw new Error('EXPORT_FORMAT_UNSUPPORTED');
}
