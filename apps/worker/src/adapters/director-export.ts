import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { DirectorRenderer } from '@vega/application';
type DirectorDocument = Parameters<DirectorRenderer['render']>[1];
import { directorHtml } from '@vega/rendering/director';
export class ChromeDirectorRenderer extends DirectorRenderer {
  override async render(format: string, document: DirectorDocument) {
    if (format !== 'pdf') return super.render(format, document);
    const root = fileURLToPath(new URL('../../../../packages/rendering/fonts/', import.meta.url)),
      mono = await readFile(root + 'DroidSansMono.ttf'),
      arabic = await readFile(root + 'NotoNaskhArabic-Regular.ttf');
    const browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 10000 }),
      deadline = setTimeout(() => {
        void browser.close().catch(() => {});
      }, 30000);
    try {
      const page = await browser.newPage({ javaScriptEnabled: false });
      await page.route('**/*', (r) => r.abort());
      await page.setContent(
        directorHtml(document, {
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
          renderer: 'vega-director-chrome-1',
          chromium: browser.version(),
          fonts: [mono, arabic].map((b) => createHash('sha256').update(b).digest('hex')),
        },
      };
    } finally {
      clearTimeout(deadline);
      await browser.close();
    }
  }
}
