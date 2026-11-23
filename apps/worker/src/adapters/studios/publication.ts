import { chromium, type Page } from '@playwright/test';
import { crc32 } from 'node:zlib';
import {
  DockerScanner,
  LayoutRenderer,
  digest,
  releaseArchive,
  type ComicExportDocument,
  type StudioExportDocument,
} from '@vega/application';

type Publication = Extract<StudioExportDocument, { kind: 'publication' }>;
type ProductionProfile = Publication['content']['profile'];
type Part = Publication['content']['parts'][number];
type File = { name: string; bytes: Buffer };
export type ComicPages = {
  size: { widthPx: number; heightPx: number };
  files: File[];
};
type Render = (
  format: string,
  part: Part,
  comicPages?: ComicPages,
) => Promise<{
  bytes: Buffer;
  toolchain: Record<string, unknown>;
}>;

function pngDimensions(bytes: Buffer) {
  if (bytes.length < 33 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
    throw new Error('PUBLICATION_IMAGE_FORMAT');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function pngPrintMetadata(bytes: Buffer, ppi: number) {
  const chunk = (type: string, data: Buffer) => {
    const value = Buffer.concat([Buffer.from(type), data]);
    const result = Buffer.alloc(value.length + 8);
    result.writeUInt32BE(data.length);
    value.copy(result, 4);
    result.writeUInt32BE(crc32(value), result.length - 4);
    return result;
  };
  const density = Buffer.alloc(9);
  density.writeUInt32BE(Math.round(ppi / 0.0254));
  density.writeUInt32BE(Math.round(ppi / 0.0254), 4);
  density[8] = 1;
  const chunks = [bytes.subarray(0, 33), chunk('sRGB', Buffer.from([0])), chunk('pHYs', density)];
  for (let offset = 33; offset + 12 <= bytes.length;) {
    const end = offset + 12 + bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (!['iCCP', 'sRGB', 'pHYs', 'gAMA', 'cHRM'].includes(type))
      chunks.push(bytes.subarray(offset, end));
    offset = end;
  }
  return Buffer.concat(chunks);
}

export async function rasterVariant(
  source: Buffer,
  size: { widthPx: number; heightPx: number },
  format: 'png' | 'jpeg' | 'webp',
  crop?: Publication['content']['crop'],
  contain = false,
  existingPage?: Page,
) {
  const dimensions = pngDimensions(source);
  const area = crop ?? { x: 0, y: 0, ...dimensions };
  if (
    ![area.x, area.y, area.width, area.height].every(Number.isSafeInteger) ||
    area.x < 0 ||
    area.y < 0 ||
    area.width < 1 ||
    area.height < 1 ||
    area.x + area.width > dimensions.width ||
    area.y + area.height > dimensions.height
  )
    throw new Error('PUBLICATION_CROP_INVALID');
  if (size.widthPx * size.heightPx > 20000000) throw new Error('PUBLICATION_IMAGE_PIXEL_LIMIT');
  const browser = existingPage
    ? null
    : await chromium.launch({ channel: 'chrome', headless: true, timeout: 10000 });
  const deadline = browser ? setTimeout(() => void browser.close(), 20000) : undefined;
  try {
    const page = existingPage ?? (await browser!.newPage());
    if (!existingPage) await page.route('**/*', (route) => route.abort());
    const encoded = await page.evaluate(
      async ({ input, size, area, format, contain }) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + input;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = size.widthPx;
        canvas.height = size.heightPx;
        const ctx = canvas.getContext('2d', { colorSpace: 'srgb' })!;
        const scale = contain
          ? Math.min(canvas.width / area.width, canvas.height / area.height)
          : 1;
        const w = contain ? area.width * scale : canvas.width;
        const h = contain ? area.height * scale : canvas.height;
        if (contain || format === 'jpeg') {
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          image,
          area.x,
          area.y,
          area.width,
          area.height,
          (canvas.width - w) / 2,
          (canvas.height - h) / 2,
          w,
          h,
        );
        const output = canvas.toDataURL('image/' + format, 0.95);
        if (!output.startsWith('data:image/' + format + ';base64,'))
          throw new Error('PUBLICATION_IMAGE_FORMAT');
        const check = new Image();
        check.src = output;
        await check.decode();
        if (check.naturalWidth !== size.widthPx || check.naturalHeight !== size.heightPx)
          throw new Error('PUBLICATION_IMAGE_DIMENSIONS');
        return output.split(',')[1]!;
      },
      { input: source.toString('base64'), size, area, format, contain },
    );
    return Buffer.from(encoded, 'base64');
  } finally {
    clearTimeout(deadline);
    await browser?.close();
  }
}

function checkRaster(
  bytes: Buffer,
  widthMm: number,
  heightMm: number,
  ppi: number,
  location: string,
  cover = false,
) {
  const { width, height } = pngDimensions(bytes);
  const scale = (cover ? Math.max : Math.min)(widthMm / width, heightMm / height);
  if (25.4 / scale + 0.001 < ppi) throw new Error('PUBLICATION_RESOLUTION:' + location);
}

async function printPdf(
  runner: DockerScanner,
  profile: ProductionProfile,
  width: number,
  height: number,
  inputs: { bytes: string; hasBleed: boolean }[],
  blankBacks = false,
) {
  const out = await runner.run({
    operation: 'publication_pdf',
    inputs,
    width,
    height,
    bleed: profile.size.bleedMm,
    blankBacks,
  });
  if (typeof out.error === 'string') throw new Error(out.error);
  if (typeof out.bytes !== 'string' || !out.inspection) throw new Error('PUBLICATION_PDF_FAILED');
  const bytes = Buffer.from(out.bytes, 'base64');
  if ((out.inspection as { artifactHash: string }).artifactHash !== digest(bytes))
    throw new Error('PUBLICATION_PDF_HASH');
  return { bytes, inspection: out.inspection };
}

export async function renderPublication(
  document: Publication,
  runner: DockerScanner,
  render: Render,
) {
  const { product, profile, profileId, profileHash, parts, coverId, crop } = document.content;
  const assets = new Map(document.resources.map((resource) => [resource.versionId, resource]));
  const width = profile.size.trimWidthMm!;
  const height = profile.size.trimHeightMm!;
  const files: File[] = [];
  const checks: unknown[] = [];
  const prepare = <T extends Part>(part: T) => ({
    ...part,
    resources: document.resources.filter((resource) => {
      if (part.kind === 'comic')
        return part.content.imageLayers.some((l) => l.assetVersionId === resource.versionId);
      if (part.kind === 'coloring')
        return part.content.overlays.some((l) => l.assetVersionId === resource.versionId);
      return false;
    }),
  });
  const png = (id: string) => Buffer.from(assets.get(id)!.bytes, 'base64');
  const pdf = async (
    name: string,
    w: number,
    h: number,
    inputs: { bytes: string; hasBleed: boolean }[],
    blankBacks = false,
  ) => {
    const result = await printPdf(runner, profile, w, h, inputs, blankBacks);
    files.push({ name, bytes: result.bytes });
    checks.push({ file: name, inspection: result.inspection });
  };

  if (product === 'image') {
    const input = png(document.sourceId);
    const source = pngDimensions(input);
    const ppi = profile.ppi!;
    const output = profile.digitalImage ?? {
      format: 'png' as const,
      widthPx: Math.ceil((width * ppi) / 25.4),
      heightPx: Math.ceil((height * ppi) / 25.4),
    };
    const ratio = output.widthPx / output.heightPx;
    const area = crop ?? {
      x: Math.floor((source.width - Math.min(source.width, Math.floor(source.height * ratio))) / 2),
      y: Math.floor(
        (source.height - Math.min(source.height, Math.floor(source.width / ratio))) / 2,
      ),
      width: Math.min(source.width, Math.floor(source.height * ratio)),
      height: Math.min(source.height, Math.floor(source.width / ratio)),
    };
    if (Math.abs(area.width - area.height * ratio) > Math.max(1, ratio))
      throw new Error('PUBLICATION_CROP_ASPECT');
    if (profile.testPrint && (area.width < output.widthPx || area.height < output.heightPx))
      throw new Error('PUBLICATION_RESOLUTION:image');
    const bytes = await rasterVariant(input, output, output.format, area);
    files.push({
      name: 'image.' + (output.format === 'jpeg' ? 'jpg' : output.format),
      bytes: profile.testPrint ? pngPrintMetadata(bytes, ppi) : bytes,
    });
    checks.push({
      ...output,
      colorSpace: 'sRGB',
      crop: area,
      ...(profile.testPrint
        ? {
            widthMm: width,
            heightMm: height,
            effectivePpi: Math.min((area.width * 25.4) / width, (area.height * 25.4) / height),
          }
        : {}),
    });
  }

  if (product === 'comic') {
    const comic = prepare(parts[0] as ComicExportDocument);
    const pages = comic.content.issues.flatMap((issue) =>
      issue.chapters.flatMap((chapter) =>
        comic.content.format === 'comic' ? chapter.pages : chapter.chunks,
      ),
    );
    if (profile.testPrint) {
      if (
        comic.content.format !== 'comic' ||
        pages.some(
          (page) =>
            page.width !== width || page.height !== height || page.safe < profile.size.safeMm!,
        )
      )
        throw new Error('PUBLICATION_COMIC_PAGE_GEOMETRY');
      for (const page of pages) {
        for (const panel of page.panels) {
          const margin = profile.size.safeMm!;
          if (
            panel.x < margin ||
            panel.y < margin ||
            panel.x + panel.width > width - margin ||
            panel.y + panel.height > height - margin
          )
            throw new Error('PUBLICATION_SAFE_AREA:' + page.id);
          for (const layer of comic.content.imageLayers.filter(
            (layer) => layer.panelId === panel.id,
          ))
            checkRaster(
              png(layer.assetVersionId),
              panel.width,
              panel.height,
              profile.ppi!,
              page.id,
            );
        }
      }
      const result = await render('pdf', comic);
      await pdf('comic.pdf', width, height, [
        { bytes: result.bytes.toString('base64'), hasBleed: false },
      ]);
      checks.push({ pageOrder: pages.map((page) => page.id), renderer: result.toolchain });
    } else {
      const result = await render('png', comic, { size: profile.digitalImage!, files });
      checks.push({
        pageOrder: pages.map((page) => page.id),
        size: profile.digitalImage,
        renderer: result.toolchain,
      });
    }
  }

  if (product === 'coloring') {
    const inputs = [];
    for (const part of parts) {
      if (part.kind !== 'coloring') continue;
      const index = inputs.length + 1;
      if (part.content.widthMm !== width || part.content.heightMm !== height)
        throw new Error('PUBLICATION_COLORING_PAGE_GEOMETRY:page.' + index);
      for (const overlay of part.content.overlays)
        checkRaster(
          png(overlay.assetVersionId),
          overlay.width,
          overlay.height,
          profile.ppi!,
          'page.' + index,
        );
      const rendered = await render('pdf', prepare(part));
      inputs.push({ bytes: rendered.bytes.toString('base64'), hasBleed: false });
    }
    await pdf('coloring.pdf', width, height, inputs, profile.testPrint!.blankBacks);
    checks.push({
      blankBacks: profile.testPrint!.blankBacks,
      pageOrder: parts.filter((part) => part.kind === 'coloring').map((part) => part.sourceId),
    });
  }

  for (const part of parts) {
    if (part.kind !== 'layout') continue;
    const cover = part.sourceId === coverId;
    const w = cover ? 2 * width + profile.testPrint!.coverSpineMm : width;
    const layout = part.content.document;
    const pages = layout.spreads.flatMap((spread) => spread.pages);
    if (
      layout.size.width !== w ||
      layout.size.height !== height ||
      layout.size.bleed !== profile.size.bleedMm ||
      layout.size.safe < profile.size.safeMm! ||
      (cover && pages.length !== 1)
    )
      throw new Error('PUBLICATION_LAYOUT_GEOMETRY:' + (cover ? 'cover' : 'interior'));
    const images: Record<string, string> = {};
    for (const [index, page] of pages.entries()) {
      for (const frame of page.frames) {
        const margin = profile.size.safeMm!;
        if (
          frame.kind === 'text' &&
          (frame.x < margin ||
            frame.y < margin ||
            frame.x + frame.width > w - margin ||
            frame.y + frame.height > height - margin)
        )
          throw new Error('PUBLICATION_SAFE_AREA:page.' + (index + 1));
        if (frame.assetVersionId) {
          const bytes = png(frame.assetVersionId);
          checkRaster(bytes, frame.width, frame.height, profile.ppi!, 'page.' + (index + 1), true);
          images[frame.assetVersionId] = 'data:image/png;base64,' + bytes.toString('base64');
        }
      }
    }
    const rendered = await new LayoutRenderer().render({
      ...part.content,
      images,
      printBleed: true,
    });
    if (!rendered.pdf)
      throw new Error('LAYOUT_PREFLIGHT_BLOCKED:' + rendered.manifest.issues.join(','));
    await pdf(cover ? 'cover.pdf' : 'interior.pdf', w, height, [
      { bytes: rendered.pdf.toString('base64'), hasBleed: true },
    ]);
    checks.push({
      role: cover ? 'cover' : 'interior',
      pages: pages.map((page) => page.id),
      renderer: rendered.manifest,
    });
  }

  const report = {
    product,
    sourceId: document.sourceId,
    profileId,
    profileHash,
    profile,
    printQualified: false,
    revisions: parts.map(({ kind, sourceId, sourceHash }) => ({ kind, sourceId, sourceHash })),
    resources: document.resources.map(({ versionId, hash, licenseVersionId }) => ({
      versionId,
      hash,
      licenseVersionId,
    })),
    checks,
    files: files.map(({ name, bytes }) => ({ name, sha256: digest(bytes) })),
  };
  return {
    bytes: releaseArchive([
      ...files,
      { name: 'report.json', bytes: Buffer.from(JSON.stringify(report, null, 2)) },
    ]),
    toolchain: { renderer: 'vega-publication-1', report },
  };
}
