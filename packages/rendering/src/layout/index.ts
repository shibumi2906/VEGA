import type { LayoutDocument } from '@vega/domain/layout';
import { escapeText } from '../localization/index.js';
export type { LayoutDocument };
export interface LayoutPayload {
  document: LayoutDocument;
  content: Record<string, { text: string; role: string; styleId: string; sourceHash: string }>;
  images: Record<string, string>;
  printBleed?: boolean;
}
export function layoutHtml({ document: d, images, printBleed }: LayoutPayload) {
  const esc = escapeText,
    pages = d.spreads.flatMap((s) => s.pages),
    notes = d.stories.some((s) => s.blocks.some((b) => b.role === 'note')),
    bleed = printBleed ? d.size.bleed : 0,
    width = d.size.width + 2 * bleed,
    heightMm = d.size.height + 2 * bleed,
    inset = d.size.safe + bleed;
  return `<!doctype html><html lang="${esc(d.locale)}" dir="${d.locale === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8"><title>${esc(d.title)}</title><style>@page{size:${width}mm ${heightMm}mm;margin:0}*{box-sizing:border-box}body{margin:0;font:12pt/1.5 NotoSans,NotoNaskhArabic-Regular,NotoSansDevanagari,NotoSansEthiopic,NotoSansThai,NotoSansCJKsc-Regular}.sheet{position:relative;width:${width}mm;height:${heightMm}mm;break-after:page;overflow:hidden}.sheet:last-child{break-after:auto}.frame{position:absolute;overflow:hidden;white-space:pre-wrap;overflow-wrap:anywhere}.frame p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.notes{position:absolute;bottom:${inset}mm;left:${inset}mm;right:${inset}mm;height:20mm;font-size:8pt;line-height:1.3}.running{position:absolute;left:${inset}mm;right:${inset}mm;font-size:9pt}.header{top:${printBleed ? inset : 3}mm}.footer{bottom:${printBleed ? inset : 3}mm}bdi{unicode-bidi:isolate}a{color:inherit;text-decoration:none}</style>${pages
    .map((p, index) => {
      const master = d.masters.find((m) => m.id === p.masterId)!,
        running = (s: string) =>
          esc(
            s.replaceAll('{page}', String(index + 1)).replaceAll('{pages}', String(pages.length)),
          );
      return `<section class="sheet" data-page="${index + 1}"><header class="running header">${running(master.header)}</header><footer class="running footer">${running(master.footer)}</footer>${p.frames
        .map((f) => {
          const style = d.styles.object.find((s) => s.id === f.objectStyleId)!,
            height =
              f.kind === 'text' && notes
                ? Math.max(0, Math.min(f.height, d.size.height - d.size.safe - 20 - f.y))
                : f.height;
          return `<div class="frame" id="f-${f.id}" data-frame="${f.id}" data-kind="${f.kind}" style="left:${f.x + bleed}mm;top:${f.y + bleed}mm;width:${f.width}mm;height:${height}mm;z-index:${f.z};border:${style.borderMm}mm solid ${style.stroke};background:${style.fill}">${f.kind === 'image' ? `<img alt="" src="${images[f.assetVersionId!] ?? ''}" style="width:100%;height:100%;object-fit:${printBleed ? 'cover' : 'contain'}">` : ''}</div>`;
        })
        .join('')}${notes ? '<aside class="notes"></aside>' : ''}</section>`;
    })
    .join('')}</html>`;
}
