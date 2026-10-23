import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { languageHtml, type LanguageFrame } from '@vega/rendering/localization';
import { fontCodepoints } from '@vega/rendering/localization/fonts';
interface Font {
  file: string;
  sha256: string;
  licenseFile: string;
}
export async function localizationFontBundle() {
  const root = fileURLToPath(new URL('../../../rendering/fonts/', import.meta.url));
  const main = JSON.parse(await readFile(root + 'manifest.json', 'utf8')),
    extra = JSON.parse(await readFile(root + 'localization-manifest.json', 'utf8'));
  const fonts: Font[] = [...main.fonts, ...extra.fonts],
    points = new Set<number>(),
    faces: string[] = [];
  for (const font of fonts) {
    const bytes = await readFile(root + font.file);
    if (createHash('sha256').update(bytes).digest('hex') !== font.sha256)
      throw new Error('FONT_HASH_MISMATCH');
    if (!(await readFile(root + font.licenseFile)).length) throw new Error('FONT_LICENSE_MISSING');
    for (const cp of fontCodepoints(bytes)) points.add(cp);
    faces.push(
      `@font-face{font-family:"${font.file.replace(/\.(ttf|otf)$/, '')}";src:url(data:font/ttf;base64,${bytes.toString('base64')})}`,
    );
  }
  return { fonts, points, faces };
}
export class LanguageRenderer {
  async render(input: LanguageFrame) {
    const html = languageHtml(input);
    const { points, faces, fonts } = await localizationFontBundle();
    const missing = [...new Set([...input.text].map((c) => c.codePointAt(0)!))].filter(
      (cp) => ![9, 10, 13, 0x200c, 0x200d].includes(cp) && !points.has(cp),
    );
    const issues = missing.map((cp) => 'MISSING_GLYPH:U+' + cp.toString(16).toUpperCase());
    if (issues.length)
      return {
        issues,
        missing,
        overflow: false,
        pdf: null,
        html,
        fontHashes: fonts.map((f) => f.sha256),
        browser: null,
      };
    const browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 10000 }),
      timer = setTimeout(() => void browser.close(), 30000);
    try {
      const page = await browser.newPage({ javaScriptEnabled: false });
      await page.route('**/*', (r) => r.abort());
      await page.setContent(html.replace('</style>', faces.join('') + '</style>'));
      await page.evaluate(() => document.fonts.ready);
      const metrics = await page.locator('#language-frame').evaluate((el) => ({
        overflow: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1,
        text: el.textContent,
        width: el.clientWidth,
        height: el.clientHeight,
      }));
      if (metrics.text !== input.text) throw new Error('BIDI_TEXT_CHANGED');
      if (metrics.overflow) issues.push('TEXT_OVERFLOW');
      return {
        issues,
        missing,
        overflow: metrics.overflow,
        pdf: issues.length
          ? null
          : await page.pdf({ preferCSSPageSize: true, printBackground: true }),
        html,
        fontHashes: fonts.map((f) => f.sha256),
        browser: browser.version(),
        metrics,
      };
    } finally {
      clearTimeout(timer);
      await browser.close();
    }
  }
}
/** Add only fonts needed beyond the legacy Latin/Arabic pair, preserving its metrics. */
export async function legacyLanguageFonts(text: string) {
  const bundle = await localizationFontBundle(),
    selected: number[] = [0, 1],
    supported = new Set<number>();
  const cmap = (index: number) =>
    fontCodepoints(Buffer.from(bundle.faces[index]!.match(/base64,([^)]*)/)![1]!, 'base64'));
  for (const i of selected) for (const cp of cmap(i)) supported.add(cp);
  const required = [...new Set([...text].map((c) => c.codePointAt(0)!))];
  for (let i = 2; i < bundle.fonts.length; i++) {
    const points = cmap(i);
    if (required.some((cp) => !supported.has(cp) && points.has(cp))) {
      selected.push(i);
      for (const cp of points) supported.add(cp);
    }
  }
  if (required.some((cp) => ![9, 10, 13, 0x200c, 0x200d].includes(cp) && !supported.has(cp)))
    throw new Error('STUDIO_GLYPH_MISSING');
  return {
    supported,
    css: selected
      .filter((i) => i > 1)
      .map((i) => bundle.faces[i])
      .join(''),
    fallback: selected
      .filter((i) => i > 1)
      .map((i) => bundle.fonts[i]!.file.replace(/\.(ttf|otf)$/, ''))
      .join(','),
    hashes: selected.map((i) => bundle.fonts[i]!.sha256),
  };
}
