import { chromium } from '@playwright/test';
import { layoutHtml, type LayoutPayload } from '@vega/rendering/layout';
import { localizationFontBundle } from '../localization/index.js';
export class LayoutRenderer {
  async render(input: LayoutPayload) {
    const fonts = await localizationFontBundle(),
      all =
        Object.values(input.content)
          .map((b) => b.text)
          .join('\n') + input.document.masters.map((m) => m.header + m.footer).join('');
    if (all.length > 1000000) throw new Error('LAYOUT_TEXT_LIMIT');
    const missing = [...new Set([...all].map((c) => c.codePointAt(0)!))].filter(
      (cp) => ![9, 10, 13, 0x200c, 0x200d].includes(cp) && !fonts.points.has(cp),
    );
    if (missing.length || /[\u202a-\u202e\u2066-\u2069]/u.test(all))
      return {
        pdf: null,
        preview: null,
        manifest: {
          issues: missing.length ? missing.map((cp) => 'MISSING_GLYPH:' + cp) : ['UNSAFE_BIDI'],
          pages: 0,
          blockPages: {},
          notePages: {},
          fontHashes: fonts.fonts.map((f) => f.sha256),
        },
      };
    const browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 10000 }),
      timer = setTimeout(() => void browser.close(), 60000);
    try {
      const page = await browser.newPage({ javaScriptEnabled: false });
      await page.route('**/*', (r) => r.abort());
      await page.setContent(
        layoutHtml(input).replace('</style>', fonts.faces.join('') + '</style>'),
      );
      await page.evaluate(() => document.fonts.ready);
      const result = await page.evaluate(({ document: d, content }) => {
        const issues: string[] = [],
          blockPages: Record<string, number> = {},
          lastPages: Record<string, number> = {},
          notePages: Record<string, number> = {},
          allFrames = d.spreads.flatMap((s) => s.pages).flatMap((p) => p.frames),
          style = (id: string) => d.styles.paragraph.find((s) => s.id === id)!;
        const paragraph = (blockId: string, text: string) => {
          const b = content[blockId]!,
            s = style(b.styleId),
            c = d.styles.character.find((c) => c.id === s.characterStyleId)!,
            p = document.createElement('p');
          Object.assign(p.style, {
            fontSize: s.fontSizePt + 'pt',
            lineHeight: String(s.lineHeight),
            marginBottom: s.spaceAfterPt + 'pt',
            textAlign: s.align,
            color: c.color,
            fontWeight: c.bold ? '700' : '400',
            fontStyle: c.italic ? 'italic' : 'normal',
          });
          const span = document.createElement('span');
          span.dataset.text = 'true';
          let at = 0;
          for (const m of text.matchAll(/(https?:\/\/[^\s]+|[0-9][0-9.,:/+-]*)/gu)) {
            span.append(document.createTextNode(text.slice(at, m.index)));
            const bdi = document.createElement('bdi');
            bdi.dir = 'ltr';
            bdi.textContent = m[0];
            span.append(bdi);
            at = m.index + m[0].length;
          }
          span.append(document.createTextNode(text.slice(at)));
          p.append(span);
          return p;
        };
        const overflow = (el: HTMLElement) =>
          el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
        const lines = (p: HTMLElement) => {
          const range = document.createRange();
          range.selectNodeContents(p.querySelector('[data-text]')!);
          return new Set(
            Array.from(range.getClientRects())
              .filter((r) => r.width > 0)
              .map((r) => Math.round(r.y * 10)),
          ).size;
        };
        for (const f of allFrames.filter((f) => f.kind === 'text')) {
          const el = document.getElementById('f-' + f.id)!;
          for (const image of allFrames.filter((i) => i.kind === 'image' && i.wrap === 'around')) {
            const same = d.spreads
              .flatMap((s) => s.pages)
              .some((p) => p.frames.includes(f) && p.frames.includes(image));
            if (
              !same ||
              image.x + image.width <= f.x ||
              image.x >= f.x + f.width ||
              image.y + image.height <= f.y ||
              image.y >= f.y + f.height
            )
              continue;
            const left = image.x + image.width / 2 < f.x + f.width / 2,
              width = left ? image.x + image.width - f.x : f.x + f.width - image.x,
              top = Math.max(0, image.y - f.y),
              height = Math.min(f.height, image.y + image.height - f.y),
              float = document.createElement('div');
            Object.assign(float.style, {
              float: left ? 'left' : 'right',
              width: Math.min(f.width, width + 2) + 'mm',
              height: height + 'mm',
              shapeOutside: `inset(${top}mm 0 0 0)`,
            });
            el.append(float);
          }
        }
        for (const story of d.stories) {
          const frames = allFrames.filter((f) => f.storyId === story.id),
            head = frames.find((f) => !frames.some((n) => n.nextFrameId === f.id)),
            chain: typeof frames = [];
          let cursor = head;
          while (cursor) {
            chain.push(cursor);
            cursor = frames.find((f) => f.id === cursor!.nextFrameId);
          }
          let fi = 0;
          for (const block of story.blocks.filter((b) => b.role !== 'note')) {
            const source = content[block.id]!.text,
              segments = [
                ...new Intl.Segmenter(d.locale, { granularity: 'grapheme' }).segment(source),
              ].map((s) => s.segment);
            let offset = 0,
              once = false;
            while ((offset < segments.length || !once) && fi < chain.length) {
              const frame = document.getElementById('f-' + chain[fi]!.id)!,
                remaining = segments.slice(offset),
                p = paragraph(block.id, remaining.join(''));
              frame.append(p);
              let count = remaining.length;
              if (overflow(frame)) {
                p.remove();
                let low = 0,
                  high = remaining.length;
                while (low < high) {
                  const mid = Math.ceil((low + high) / 2),
                    probe = paragraph(block.id, remaining.slice(0, mid).join(''));
                  frame.append(probe);
                  const fits = !overflow(frame);
                  probe.remove();
                  if (fits) low = mid;
                  else high = mid - 1;
                }
                count = low;
                while (count > 0) {
                  const probe = paragraph(block.id, remaining.slice(0, count).join(''));
                  frame.append(probe);
                  const before = lines(probe);
                  probe.remove();
                  const rest = paragraph(block.id, remaining.slice(count).join(''));
                  Object.assign(rest.style, {
                    position: 'absolute',
                    visibility: 'hidden',
                    width: frame.clientWidth + 'px',
                  });
                  document.body.append(rest);
                  const after = lines(rest);
                  rest.remove();
                  if (
                    before >= style(content[block.id]!.styleId).orphans &&
                    after >= style(content[block.id]!.styleId).widows
                  )
                    break;
                  count--;
                }
                if (!count) {
                  fi++;
                  continue;
                }
                const split = paragraph(block.id, remaining.slice(0, count).join(''));
                frame.append(split);
                split.id = blockPages[block.id] ? block.id + '-' + fi : block.id;
              } else p.id = blockPages[block.id] ? block.id + '-' + fi : block.id;
              const pageNumber = Number(frame.closest('.sheet')!.getAttribute('data-page'));
              blockPages[block.id] ??= pageNumber;
              lastPages[block.id] = pageNumber;
              offset += count;
              once = true;
              if (offset < segments.length) fi++;
            }
            if (offset < segments.length || !once)
              issues.push('TEXT_OVERFLOW:' + story.id + ':' + block.id);
          }
          const numbered = story.blocks.filter((b) => b.role === 'note');
          numbered.forEach((note, index) => {
            const anchor =
                note.noteForBlockId ?? story.blocks.filter((b) => b.role !== 'note').at(-1)?.id,
              number = anchor ? lastPages[anchor] : undefined;
            if (!number) {
              issues.push('NOTE_ANCHOR_MISSING:' + note.id);
              return;
            }
            const area = document.querySelector(
              `.sheet[data-page="${number}"] .notes`,
            ) as HTMLElement | null;
            if (!area) {
              issues.push('NOTE_AREA_MISSING');
              return;
            }
            const p = document.createElement('p');
            p.textContent = String(index + 1) + '. ' + content[note.id]!.text;
            area.append(p);
            notePages[note.id] = number;
            const parts = Array.from(
              document.querySelectorAll(`[id="${anchor}"],[id^="${anchor}-"]`),
            );
            const sup = document.createElement('sup');
            sup.textContent = String(index + 1);
            parts.at(-1)?.append(sup);
            if (overflow(area)) issues.push('NOTES_OVERFLOW:' + number);
          });
        }
        const headings = d.stories.flatMap((s) => s.blocks).filter((b) => b.role === 'heading');
        for (const f of allFrames.filter((f) => f.kind === 'toc')) {
          const el = document.getElementById('f-' + f.id)!;
          for (const b of headings) {
            if (!blockPages[b.id]) {
              issues.push('TOC_TARGET_MISSING:' + b.id);
              continue;
            }
            const p = document.createElement('p'),
              a = document.createElement('a');
            a.href = '#' + b.id;
            a.textContent = content[b.id]!.text + ' · ' + blockPages[b.id];
            p.append(a);
            el.append(p);
          }
          if (overflow(el)) issues.push('TOC_OVERFLOW:' + f.id);
        }
        for (const f of allFrames.filter((f) => f.kind === 'text'))
          if (overflow(document.getElementById('f-' + f.id)!)) issues.push('TEXT_OVERFLOW:' + f.id);
        return {
          issues: [...new Set(issues)],
          pages: d.spreads.flatMap((s) => s.pages).length,
          blockPages,
          notePages,
        };
      }, input);
      const manifest = {
        ...result,
        fontHashes: fonts.fonts.map((f) => f.sha256),
        renderer: 'vega-layout-chrome-1',
        browser: browser.version(),
      };
      return {
        manifest,
        pdf: result.issues.length
          ? null
          : await page.pdf({ preferCSSPageSize: true, printBackground: true }),
        preview: await page.locator('.sheet').first().screenshot(),
      };
    } finally {
      clearTimeout(timer);
      await browser.close();
    }
  }
}
