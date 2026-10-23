import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { BookRenderer, type BookExportDocument } from '@vega/application';
import { legacyLanguageFonts } from '@vega/application';
export class ChromeBookRenderer extends BookRenderer {
  override async render(format: string, document: BookExportDocument) {
    if (format !== 'pdf') return super.render(format, document);
    const result = await this.runner.run({ operation: 'render_book_html', document });
    if (typeof result.html !== 'string') throw new Error('BOOK_HTML_RENDER_FAILED');
    const languageFonts = await legacyLanguageFonts(result.html);
    const root = fileURLToPath(new URL('../../../../packages/rendering/fonts/', import.meta.url));
    const fonts = await Promise.all(
      ['DroidSansMono.ttf', 'NotoNaskhArabic-Regular.ttf'].map((f) => readFile(root + f)),
    );
    const browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 10000 });
    const timer = setTimeout(() => void browser.close().catch(() => {}), 30000);
    try {
      const page = await browser.newPage({ javaScriptEnabled: false });
      await page.route('**/*', (r) => r.abort());
      await page.setContent(
        result.html.replace(
          '</style>',
          `@font-face {font-family:BookMono;src:url(data:font/ttf;base64,${fonts[0]!.toString('base64')})} @font-face {font-family:BookArabic;src:url(data:font/ttf;base64,${fonts[1]!.toString('base64')})}${languageFonts.css}body{font-family:BookArabic,BookMono${languageFonts.fallback ? ',' + languageFonts.fallback : ''}}</style>`,
        ),
      );
      await page.evaluate(() => globalThis.document.fonts.ready);
      const bytes = await page.pdf({
        preferCSSPageSize: true,
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate:
          '<div style="font-size:8px;text-align:center;width:100%"><span class="pageNumber"></span></div>',
      });
      return {
        bytes,
        toolchain: {
          renderer: 'vega-book-chrome-1',
          chromium: browser.version(),
          fonts: fonts.map((b) => createHash('sha256').update(b).digest('hex')),
          notes: 'endnotes with backlinks',
          languageFonts: languageFonts.hashes,
        },
      };
    } finally {
      clearTimeout(timer);
      await browser.close();
    }
  }
}
