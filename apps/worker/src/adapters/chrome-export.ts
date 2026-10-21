import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DocxRenderer } from '@vega/application';
import type { ExportDocument } from '@vega/rendering/exports';
import { screenplayHtml } from '@vega/rendering/exports';
// Local bounded Chromium profile using the already installed browser. No remote URLs.
export class ChromeExportRenderer extends DocxRenderer {
  override async render(format: string, document: ExportDocument) {
    if (format !== 'pdf') return super.render(format, document);
    if (document.pages.length > 1000) throw new Error('EXPORT_PAGE_LIMIT');
    const root = fileURLToPath(new URL('../../../../packages/rendering/fonts/', import.meta.url));
    const mono = await readFile(root + 'DroidSansMono.ttf'),
      arabic = await readFile(root + 'NotoNaskhArabic-Regular.ttf');
    const browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 10000 });
    const deadline = setTimeout(() => {
      void browser.close().catch(() => {});
    }, 30000);
    try {
      const page = await browser.newPage({ javaScriptEnabled: false });
      page.setDefaultTimeout(20000);
      await page.route('**/*', (r) => r.abort());
      await page.setContent(
        screenplayHtml(document, {
          mono: mono.toString('base64'),
          arabic: arabic.toString('base64'),
        }),
        { timeout: 20000 },
      );
      await page.evaluate(() => globalThis.document.fonts.ready);
      const bytes = await page.pdf({ preferCSSPageSize: true, printBackground: true });
      return {
        bytes,
        toolchain: {
          renderer: 'vega-chromium-1',
          chromium: browser.version(),
          layout: document.layout,
          fonts: [mono, arabic].map((b) => createHash('sha256').update(b).digest('hex')),
        },
      };
    } finally {
      clearTimeout(deadline);
      await browser.close();
    }
  }
}
