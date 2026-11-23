import { productSvg, coloringSvg, narrativePackageHtml } from '@vega/application';
import { LayoutRenderer } from '@vega/application';
import { legacyLanguageFonts } from '@vega/application';
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { DockerScanner, type StudioRenderer, type StudioExportDocument } from '@vega/application';
import { fontCodepoints } from './studios/fonts.js';
import { storyboardRows, mediaSubtitles, mediaExportProfile } from '@vega/application';
import { rasterVariant, renderPublication, type ComicPages } from './studios/publication.js';
export class ChromeStudioRenderer implements StudioRenderer {
  async education(
    format: string,
    document: Extract<StudioExportDocument, { kind: 'education-learner' | 'education-teacher' }>,
  ) {
    const manifest = {
      kind: document.kind,
      sourceId: document.sourceId,
      sourceHash: document.sourceHash,
      resources: document.resources.map(({ versionId, hash, licenseVersionId }) => ({
        versionId,
        hash,
        licenseVersionId,
      })),
    };
    if (format === 'json')
      return {
        bytes: Buffer.from(JSON.stringify({ manifest, content: document.content })),
        toolchain: { renderer: 'vega-education-json-1', manifest },
      };
    if (format === 'docx') {
      const out = await this.runner.run({ operation: 'render_education_docx', document });
      if (typeof out.bytes !== 'string') throw new Error('EDUCATION_RENDER_FAILED');
      return {
        bytes: Buffer.from(out.bytes, 'base64'),
        toolchain: { renderer: 'vega-education-docx-1', manifest },
      };
    }
    if (format !== 'pdf') throw new Error('EDUCATION_EXPORT_FORMAT_INVALID');
    const out = await this.runner.run({ operation: 'render_education_html', document });
    if (typeof out.html !== 'string') throw new Error('EDUCATION_RENDER_FAILED');
    return this.flowPdf(out.html, manifest);
  }
  async flowPdf(html: string, manifest: Record<string, unknown>) {
    const languageFonts = await legacyLanguageFonts(html);
    const root = fileURLToPath(new URL('../../../../packages/rendering/fonts/', import.meta.url));
    const fonts = await Promise.all(
      ['DroidSansMono.ttf', 'NotoNaskhArabic-Regular.ttf'].map((f) => readFile(root + f)),
    );
    const browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 10000 });
    const timer = setTimeout(() => void browser.close(), 30000);
    try {
      const page = await browser.newPage({ javaScriptEnabled: false });
      await page.route('**/*', (r) => r.abort());
      await page.setContent(
        html.replace(
          '</style>',
          `@font-face{font-family:StudioMono;src:url(data:font/ttf;base64,${fonts[0]!.toString('base64')})}@font-face{font-family:StudioArabic;src:url(data:font/ttf;base64,${fonts[1]!.toString('base64')})}${languageFonts.css}body{font-family:StudioMono,StudioArabic${languageFonts.fallback ? ',' + languageFonts.fallback : ''}}</style>`,
        ),
      );
      await page.evaluate(() => globalThis.document.fonts.ready);
      return {
        bytes: await page.pdf({ preferCSSPageSize: true, printBackground: true }),
        toolchain: {
          renderer: 'vega-studio-flow-chrome-1',
          manifest,
          chromium: browser.version(),
          fonts: languageFonts.hashes,
        },
      };
    } finally {
      clearTimeout(timer);
      await browser.close();
    }
  }
  readonly runner = new DockerScanner('vega-converter:local', 30000, 24 * 1024 * 1024, {
    memory: '128m',
    tmpfs: '/tmp:rw,noexec,nosuid,size=1048576',
    pids: '32',
  });
  async render(
    format: string,
    document: StudioExportDocument,
    comicPages?: ComicPages,
  ): Promise<{ bytes: Buffer; toolchain: Record<string, unknown> }> {
    if (document.kind === 'publication')
      return renderPublication(document, this.runner, (f, part, pages) =>
        this.render(f, part, pages),
      );
    if (document.kind === 'layout') {
      if (format === 'json')
        return {
          bytes: Buffer.from(JSON.stringify(document.content)),
          toolchain: { renderer: 'vega-layout-json-1', sourceHash: document.sourceHash },
        };
      if (format !== 'pdf') throw new Error('LAYOUT_EXPORT_FORMAT');
      const out = await new LayoutRenderer().render(document.content);
      if (!out.pdf) throw new Error('LAYOUT_PREFLIGHT_BLOCKED:' + out.manifest.issues.join(','));
      return { bytes: out.pdf, toolchain: { ...out.manifest, sourceHash: document.sourceHash } };
    }
    if (document.kind === 'narrative') {
      const manifest = document.content.manifest;
      if (format === 'json')
        return {
          bytes: Buffer.from(JSON.stringify(document.content)),
          toolchain: { renderer: 'vega-narrative-package-1', manifest },
        };
      const html = narrativePackageHtml(document.content);
      if (format === 'html')
        return {
          bytes: Buffer.from(html),
          toolchain: { renderer: 'vega-narrative-document-1', manifest },
        };
      if (format === 'pdf') return this.flowPdf(html, manifest);
      throw new Error('NARRATIVE_EXPORT_FORMAT');
    }
    if (document.kind === 'media') {
      const manifest = {
        kind: 'animatic',
        sourceId: document.sourceId,
        sourceHash: document.sourceHash,
        profile: mediaExportProfile,
        timeline: document.content.timeline,
        sourceVersions: document.content.sourceVersions,
        resources: document.resources.map(({ versionId, hash, rights, licenseVersionId }) => ({
          versionId,
          hash,
          rights,
          licenseVersionId,
        })),
        proxiesUsed: false,
      };
      if (format === 'json')
        return {
          bytes: Buffer.from(JSON.stringify(manifest)),
          toolchain: { renderer: 'vega-media-manifest-1', manifest },
        };
      if (format === 'vtt' || format === 'srt')
        return {
          bytes: Buffer.from(mediaSubtitles(document.content.timeline, format)),
          toolchain: { renderer: 'vega-media-subtitles-1', manifest },
        };
      if (format !== 'mp4') throw new Error('MEDIA_EXPORT_FORMAT');
      const runner = new DockerScanner('vega-media:local', 60000, 24 * 1024 * 1024, {
        memory: '512m',
        tmpfs: '/tmp:rw,noexec,nosuid,size=268435456',
        pids: '64',
      });
      const out = await runner.run({ operation: 'media_render', document });
      if (typeof out.bytes !== 'string') throw new Error('MEDIA_RENDER_FAILED');
      return {
        bytes: Buffer.from(out.bytes, 'base64'),
        toolchain: {
          renderer: 'vega-media-ffmpeg-1',
          manifest,
          ffmpeg: out.toolchain,
          metadata: out.metadata,
        },
      };
    }
    if (document.kind === 'storyboard') {
      const rows = storyboardRows(document.content);
      const manifest = {
        kind: document.kind,
        sourceId: document.sourceId,
        sourceHash: document.sourceHash,
        rows,
        resources: document.resources.map(({ versionId, hash, licenseVersionId, rights }) => ({
          versionId,
          hash,
          licenseVersionId,
          rights,
        })),
      };
      if (format === 'json')
        return {
          bytes: Buffer.from(JSON.stringify({ manifest, content: document.content })),
          toolchain: { renderer: 'vega-storyboard-json-1', manifest },
        };
      if (format === 'csv') {
        const cell = (s: unknown) =>
          '"' +
          String(s)
            .replace(/^[=+@\-\t\r]/, "'" + '$&')
            .replaceAll('"', '""') +
          '"';
        const csv = [
          [
            'number',
            'startMs',
            'endMs',
            'durationMs',
            'description',
            'camera',
            'location',
            'source',
            'imageVersionId',
            'placeholder',
          ],
          ...rows.map((r) => [
            r.number,
            r.startMs,
            r.endMs,
            r.durationMs,
            r.description,
            r.camera,
            r.location,
            JSON.stringify(r.source),
            r.imageVersionId ?? '',
            r.placeholder,
          ]),
        ]
          .map((r) => r.map(cell).join(','))
          .join('\r\n');
        return {
          bytes: Buffer.from('\ufeff' + csv),
          toolchain: { renderer: 'vega-storyboard-csv-1', manifest },
        };
      }
      if (format === 'editable') {
        const files: Record<string, string> = {
          'manifest.json': Buffer.from(
            JSON.stringify({ manifest, content: document.content }),
          ).toString('base64'),
        };
        for (const r of document.resources) files['resources/' + r.versionId + '.png'] = r.bytes;
        const out = await this.runner.run({ operation: 'studio_package', files });
        if (typeof out.bytes !== 'string') throw new Error('STORYBOARD_PACKAGE_FAILED');
        return {
          bytes: Buffer.from(out.bytes, 'base64'),
          toolchain: { renderer: 'vega-storyboard-editable-1', manifest },
        };
      }
      if (format !== 'pdf') throw new Error('STORYBOARD_EXPORT_FORMAT');
      const out = await this.runner.run({ operation: 'render_storyboard_html', document });
      if (typeof out.html !== 'string') throw new Error('STORYBOARD_RENDER_FAILED');
      return this.flowPdf(out.html, manifest);
    }
    if (document.kind === 'education-learner' || document.kind === 'education-teacher')
      return this.education(format, document);
    if (document.kind === 'coloring' || document.kind === 'product')
      return this.vector(format, document);
    if (document.kind !== 'comic') throw new Error('STUDIO_KIND_UNSUPPORTED');
    const root = fileURLToPath(new URL('../../../../packages/rendering/fonts/', import.meta.url));
    const names = ['DroidSansMono.ttf', 'NotoNaskhArabic-Regular.ttf'],
      fonts = await Promise.all(names.map((n) => readFile(root + n)));
    const languageFonts = await legacyLanguageFonts(
      (document.content.languageLayers ?? [])
        .flatMap((l) => l.objects.map((o) => o.text))
        .join('\n'),
    );
    const supported = languageFonts.supported;
    for (const l of document.content.languageLayers ?? [])
      for (const o of l.objects)
        for (const ch of o.text)
          if (!supported.has(ch.codePointAt(0)!) && !/[\n\r\t]/.test(ch))
            throw new Error('STUDIO_GLYPH_MISSING U+' + ch.codePointAt(0)!.toString(16));
    const rendered = await this.runner.run({ operation: 'render_comic_html', document });
    if (!Array.isArray(rendered.pages) || typeof rendered.style !== 'string')
      throw new Error('STUDIO_RENDER_FAILED');
    const pages = rendered.pages as {
      id: string;
      width: number;
      height: number;
      unit: string;
      gapAfter: number;
      body: string;
    }[];
    if (pages.length > 200) throw new Error('STUDIO_PAGE_LIMIT');
    for (const p of pages) {
      const scale = p.unit === 'mm' ? 96 / 25.4 : 1,
        w = Math.ceil(p.width * scale),
        h = Math.ceil(p.height * scale);
      if (w > 16000 || h > 16000 || w * h > 20000000) throw new Error('STUDIO_DIMENSION_LIMIT');
    }
    const fontCss = `<style>@font-face{font-family:StudioMono;src:url(data:font/ttf;base64,${fonts[0]!.toString('base64')})}@font-face{font-family:StudioArabic;src:url(data:font/ttf;base64,${fonts[1]!.toString('base64')})}${languageFonts.css}body,svg,.letter{font-family:StudioMono,StudioArabic${languageFonts.fallback ? ',' + languageFonts.fallback : ''}}</style>`;
    const browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 10000 });
    const deadline = setTimeout(() => void browser.close(), 60000);
    try {
      const page = await browser.newPage({ javaScriptEnabled: false });
      await page.route('**/*', (r) => r.abort());
      const files: Record<string, string> = {};
      const htmls: string[] = [];
      for (const p of pages) {
        const html = `<!doctype html><html lang="${document.content.languageLayers?.[0]?.language ?? 'en'}"><head><meta charset="utf-8">${rendered.style}${fontCss}<style>@page{size:${p.width}${p.unit} ${p.height}${p.unit};margin:0}</style></head><body>${p.body}</body></html>`;
        await page.setViewportSize({
          width: Math.ceil(p.width * (p.unit === 'mm' ? 96 / 25.4 : 1)),
          height: Math.min(16000, Math.ceil(p.height * (p.unit === 'mm' ? 96 / 25.4 : 1))),
        });
        await page.setContent(html);
        await page.evaluate(() => globalThis.document.fonts.ready);
        const overflow = await page
          .locator('.letter')
          .evaluateAll((elements) =>
            elements
              .filter(
                (e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1,
              )
              .map((e) => e.getAttribute('data-object')),
          );
        if (overflow.length) throw new Error('STUDIO_TEXT_OVERFLOW ' + overflow.join(','));
        if (format === 'png') {
          const png = await page.locator('.page').screenshot({ timeout: 20000 });
          if (comicPages) {
            comicPages.files.push({
              name: 'page-' + String(comicPages.files.length + 1).padStart(3, '0') + '.png',
              bytes: await rasterVariant(png, comicPages.size, 'png', undefined, true, page),
            });
          } else {
            files['pages/' + p.id + '.png'] = png.toString('base64');
          }
        }
        if (format === 'web')
          files['chunks/' + p.id + '.html'] = Buffer.from(html).toString('base64');
        htmls.push(p.body);
      }
      let bytes: Buffer;
      if (comicPages) {
        bytes = Buffer.alloc(0);
      } else if (format === 'pdf') {
        if (
          pages.some(
            (p) =>
              p.width !== pages[0]!.width ||
              p.height !== pages[0]!.height ||
              p.unit !== pages[0]!.unit,
          )
        )
          throw new Error('PDF_MIXED_PAGE_SIZES_USE_CHUNKS');
        const p = pages[0]!;
        await page.setContent(
          `${rendered.style}${fontCss}<style>@page{size:${p.width}${p.unit} ${p.height}${p.unit};margin:0}</style>${htmls.join('')}`,
        );
        await page.evaluate(() => globalThis.document.fonts.ready);
        bytes = await page.pdf({ preferCSSPageSize: true, printBackground: true });
      } else if (format === 'editable') {
        const result = await this.runner.run({ operation: 'render_comic_editable', document });
        if (typeof result.bytes !== 'string') throw new Error('STUDIO_PACKAGE_FAILED');
        bytes = Buffer.from(result.bytes, 'base64');
      } else {
        if (format === 'web')
          files['index.html'] = Buffer.from(
            `${rendered.style}${fontCss}${pages.map((p) => `<section style="margin-bottom:${p.gapAfter}px">${p.body}</section>`).join('')}`,
          ).toString('base64');
        files['manifest.json'] = Buffer.from(
          JSON.stringify({
            ...(rendered.manifest as Record<string, unknown>),
            pages: pages.map(({ id, width, height, unit, gapAfter }) => ({
              id,
              width,
              height,
              unit,
              gapAfter,
            })),
          }),
        ).toString('base64');
        const result = await this.runner.run({ operation: 'studio_package', files });
        if (typeof result.bytes !== 'string') throw new Error('STUDIO_PACKAGE_FAILED');
        bytes = Buffer.from(result.bytes, 'base64');
      }
      return {
        bytes,
        toolchain: {
          renderer: 'vega-studio-chrome-1',
          chromium: browser.version(),
          fonts: fonts.map((f) => createHash('sha256').update(f).digest('hex')),
          fontLicenses: ['Apache-2.0', 'OFL-1.1'],
          glyphCheck: 'bundled cmap',
          languageFonts: languageFonts.hashes,
          overflowCheck: 'DOM scroll bounds',
          artworkHash: document.artworkHash,
        },
      };
    } finally {
      clearTimeout(deadline);
      await browser.close();
    }
  }
  async vector(
    format: string,
    document: Extract<StudioExportDocument, { kind: 'coloring' | 'product' }>,
  ) {
    const d = document.content,
      resources = Object.fromEntries(document.resources.map((r) => [r.versionId, r.bytes]));
    const ppi = document.kind === 'product' ? document.content.profile.ppi : document.content.ppi;
    const fontRoot = fileURLToPath(
        new URL('../../../../packages/rendering/fonts/', import.meta.url),
      ),
      fonts = await Promise.all(
        ['DroidSansMono.ttf', 'NotoNaskhArabic-Regular.ttf'].map((n) => readFile(fontRoot + n)),
      );
    const supported = new Set(fonts.flatMap((f) => [...fontCodepoints(f)]));
    const texts =
      document.kind === 'product'
        ? document.content.objects.filter((o) => o.kind === 'text').map((o) => o.text)
        : document.content.objects.map((o) => o.colorNumber);
    for (const text of texts)
      for (const ch of text)
        if (!supported.has(ch.codePointAt(0)!)) throw new Error('STUDIO_GLYPH_MISSING');
    let svg =
      document.kind === 'product'
        ? productSvg(document.content, resources)
        : coloringSvg(document.content, resources);
    const fontStyle = `<style>@font-face{font-family:StudioMono;src:url(data:font/ttf;base64,${fonts[0]!.toString('base64')})}@font-face{font-family:StudioArabic;src:url(data:font/ttf;base64,${fonts[1]!.toString('base64')})}</style>`;
    svg = svg.replace(/(<svg[^>]*>)/, '$1' + fontStyle);
    const check = await this.runner.run({ operation: 'preflight_coloring_svg', svg });
    if (check.safe !== true) throw new Error('COLORING_UNSAFE_SVG');
    const manifest = {
      ...document,
      resources: document.resources.map(({ versionId, mime, hash, rights, licenseVersionId }) => ({
        versionId,
        mime,
        hash,
        rights,
        licenseVersionId,
      })),
      limitations: {
        vector: 'original allowed paths; no tracing accuracy claim',
        raster: 'PNG overlays preserve native pixels; effective resolution must be reviewed',
        printSides: document.kind === 'coloring' ? document.content.profile.sides : null,
      },
      renderer: 'vega-studio-vector-1',
    };
    let bytes: Buffer;
    {
      if (
        format === 'png' &&
        Math.ceil((d.widthMm * ppi) / 25.4) * Math.ceil((d.heightMm * ppi) / 25.4) > 20000000
      )
        throw new Error('STUDIO_PIXEL_LIMIT');
      const browser = await chromium.launch({ channel: 'chrome', headless: true, timeout: 10000 }),
        deadline = setTimeout(() => void browser.close(), 30000);
      try {
        const context = await browser.newContext({
          javaScriptEnabled: false,
          deviceScaleFactor: format === 'png' ? ppi / 96 : 1,
        });
        const page = await context.newPage();
        await page.route('**/*', (r) => r.abort());
        await page.setViewportSize({
          width: Math.ceil((d.widthMm * 96) / 25.4),
          height: Math.ceil((d.heightMm * 96) / 25.4),
        });
        await page.setContent(
          `<style>body{margin:0}svg{display:block}@page{size:${d.widthMm}mm ${d.heightMm}mm;margin:0}</style>${svg}`,
        );
        await page.evaluate(() => globalThis.document.fonts.ready);
        const overflow = await page.locator('svg svg').evaluateAll((elements) =>
          elements
            .map((element) => {
              const e = element as SVGSVGElement,
                b = e.getBBox();
              return {
                x: b.x,
                y: b.y,
                width: b.width,
                height: b.height,
                viewportWidth: e.width.baseVal.value,
                viewportHeight: e.height.baseVal.value,
              };
            })
            .filter(
              (b) =>
                b.x < -0.1 ||
                b.y < -0.1 ||
                b.x + b.width > b.viewportWidth + 0.1 ||
                b.y + b.height > b.viewportHeight + 0.1,
            ),
        );
        if (overflow.length)
          throw new Error('PRODUCT_GEOMETRY_OVERFLOW ' + JSON.stringify(overflow));
        if (format === 'svg') bytes = Buffer.from(svg);
        else if (format === 'pdf') {
          bytes = await page.pdf({ preferCSSPageSize: true, printBackground: true });
          if (document.kind === 'product') {
            const out = await this.runner.run({
              operation: 'product_pdf_boxes',
              bytes: bytes.toString('base64'),
              profile: document.content.profile,
            });
            if (typeof out.bytes !== 'string') throw new Error('PRODUCT_PDF_BOXES_FAILED');
            bytes = Buffer.from(out.bytes, 'base64');
          }
        } else {
          const png = await page.locator('body > svg').screenshot();
          const output = await this.runner.run({
            operation: 'studio_png_ppi',
            bytes: png.toString('base64'),
            ppi,
          });
          if (typeof output.bytes !== 'string') throw new Error('PNG_PPI_FAILED');
          bytes = Buffer.from(output.bytes, 'base64');
        }
      } finally {
        clearTimeout(deadline);
        await browser.close();
      }
    }
    return {
      bytes,
      toolchain: {
        renderer: 'vega-studio-vector-1',
        manifest,
        physical: { widthMm: d.widthMm, heightMm: d.heightMm, ppi },
        svgSafe: true,
        fonts: fonts.map((f) => createHash('sha256').update(f).digest('hex')),
        fontLicenses: ['Apache-2.0', 'OFL-1.1'],
        colorSpace: document.kind === 'product' ? 'sRGB working space; not PDF/X or CMYK' : null,
      },
    };
  }
}
