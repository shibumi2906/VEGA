import { orderedBlocks, scriptBlockType } from '@vega/domain/screenplay';
import type { ExportDocument } from './exports.js';
export function csvCell(value: string) {
  // Prefix formula-like cells before RFC4180 quoting; retain 2A/2B as text.
  const first = Array.from(value).find((c) => c.charCodeAt(0) > 32 && !/\s/.test(c)) ?? '';
  const safe = ['=', '+', '@', '-'].includes(first) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function screenplayCsv(document: ExportDocument) {
  return (
    [
      ['id', 'type', 'scene_number', 'text'],
      ...orderedBlocks(document.nodes).map((n) => [
        n.id,
        scriptBlockType(n),
        String(n.data.sceneNumber ?? ''),
        n.text ?? '',
      ]),
    ]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n') + '\r\n'
  );
}
const htmlEscape = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export function screenplayHtml(document: ExportDocument, fonts: { mono: string; arabic: string }) {
  if (!/^[A-Za-z0-9+/=]+$/.test(fonts.mono) || !/^[A-Za-z0-9+/=]+$/.test(fonts.arabic))
    throw new Error('FONT_INVALID');
  const sections = [
    `<section class="title"><div>${htmlEscape(document.profile.title)}</div><div>${htmlEscape(document.profile.author)}</div>${document.profile.production ? '<div>' + htmlEscape(Object.values(document.profile.production).join(' / ')) + '</div>' : ''}</section>`,
    ...document.pages.map(
      (p) =>
        `<section><div class="number">${htmlEscape(p.label)}.</div>${p.lines.map((l) => `<div dir="auto" class="line" style="margin-left:${l.indent * 7.2}pt">${htmlEscape(l.text)}</div>`).join('')}</section>`,
    ),
  ];
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><style>@font-face{font-family:VegaMono;src:url(data:font/ttf;base64,${fonts.mono})}@font-face{font-family:VegaArabic;src:url(data:font/ttf;base64,${fonts.arabic})} @page{size:612pt 792pt;margin:0}*{box-sizing:border-box}body{margin:0;font:12pt/12pt VegaMono,VegaArabic}section{width:612pt;height:792pt;padding:72pt;break-after:page;overflow:hidden}section:last-child{break-after:auto}.line{white-space:pre;height:12pt;unicode-bidi:plaintext}.title{text-align:center;padding-top:240pt}.number{height:12pt;text-align:right}</style></head><body>${sections.join('')}</body></html>`;
}
