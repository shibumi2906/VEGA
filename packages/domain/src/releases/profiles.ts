export interface ProductionProfile {
  schemaVersion: 1;
  label: string;
  kind: 'digital' | 'print' | 'media';
  size: {
    widthMm: number | null;
    heightMm: number | null;
    trimWidthMm: number | null;
    trimHeightMm: number | null;
    bleedMm: number | null;
    safeMm: number | null;
  };
  pdfX: 'PDF/X-1a:2001' | 'PDF/X-4:2010' | null;
  colorSpace: 'sRGB' | 'CMYK' | null;
  icc: { name: string | null; sha256: string | null };
  outputIntent: string | null;
  ppi: number | null;
  fontsEmbedded: boolean | null;
  minLineMm: number | null;
  maxInkPercent: number | null;
  marks: boolean | null;
  printer: {
    name: string | null;
    specificationVersion: string | null;
    evidenceAssetVersionId: string | null;
  };
  testPrint?: { coverSpineMm: number; blankBacks: boolean };
  digitalImage?: { format: 'png' | 'jpeg' | 'webp'; widthPx: number; heightPx: number };
  media: {
    enabled: boolean;
    maxDurationSeconds: number | null;
    widthPx: number | null;
    heightPx: number | null;
    fpsNum: number | null;
    fpsDen: number | null;
    videoCodec: string | null;
    audioSampleRate: number | null;
  };
}
export const paperSizesMm = {
  A4: { width: 210, height: 297 },
  A5: { width: 148, height: 210 },
} as const;

export function testPrintProfile(format: keyof typeof paperSizesMm = 'A5'): ProductionProfile {
  const profile = profileTemplate();
  const { width, height } = paperSizesMm[format];
  return {
    ...profile,
    label: 'Тестовый профиль VEGA · ' + format,
    kind: 'print',
    size: {
      widthMm: width + 6,
      heightMm: height + 6,
      trimWidthMm: width,
      trimHeightMm: height,
      bleedMm: 3,
      safeMm: 10,
    },
    ppi: 300,
    testPrint: { coverSpineMm: 4, blankBacks: false },
  };
}
export function profileTemplate(): ProductionProfile {
  return {
    schemaVersion: 1,
    label: 'Цифровой A5',
    kind: 'digital',
    size: {
      widthMm: 148,
      heightMm: 210,
      trimWidthMm: 148,
      trimHeightMm: 210,
      bleedMm: 0,
      safeMm: 5,
    },
    pdfX: null,
    colorSpace: 'sRGB',
    icc: { name: null, sha256: null },
    outputIntent: null,
    ppi: 150,
    fontsEmbedded: true,
    minLineMm: 0.15,
    maxInkPercent: null,
    marks: false,
    printer: { name: null, specificationVersion: null, evidenceAssetVersionId: null },
    media: {
      enabled: false,
      maxDurationSeconds: null,
      widthPx: null,
      heightPx: null,
      fpsNum: null,
      fpsDen: null,
      videoCodec: null,
      audioSampleRate: null,
    },
  };
}
export function productionProfileIssues(p: ProductionProfile) {
  if (
    !p ||
    p.schemaVersion !== 1 ||
    !['digital', 'print', 'media'].includes(p.kind) ||
    typeof p.label !== 'string' ||
    !p.size ||
    !p.icc ||
    !p.printer ||
    !p.media
  )
    throw new Error('PRODUCTION_PROFILE_SCHEMA');
  const issues: string[] = [],
    num = (key: string, v: number | null, min: number, max: number) => {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) issues.push(key);
    },
    str = (key: string, v: string | null) => {
      if (typeof v !== 'string' || !v.trim() || v.length > 500) issues.push(key);
    };
  if (!p.label.trim() || p.label.length > 200) issues.push('label');
  if (p.kind !== 'media') {
    for (const key of ['widthMm', 'heightMm', 'trimWidthMm', 'trimHeightMm'] as const)
      num('size.' + key, p.size[key], 30, 1000);
    num('size.bleedMm', p.size.bleedMm, 0, 30);
    num('size.safeMm', p.size.safeMm, 0, 100);
    if (p.size.trimWidthMm && p.size.widthMm && p.size.trimWidthMm > p.size.widthMm)
      issues.push('TRIM_WIDTH_EXCEEDS_SHEET');
    if (p.size.trimHeightMm && p.size.heightMm && p.size.trimHeightMm > p.size.heightMm)
      issues.push('TRIM_HEIGHT_EXCEEDS_SHEET');
    if (
      p.size.safeMm !== null &&
      p.size.trimWidthMm !== null &&
      p.size.trimHeightMm !== null &&
      p.size.safeMm * 2 >= Math.min(p.size.trimWidthMm, p.size.trimHeightMm)
    )
      issues.push('SAFE_EXCEEDS_TRIM');
    if (p.kind === 'digital' && p.colorSpace !== 'sRGB') issues.push('DIGITAL_SRGB_REQUIRED');
    if (p.fontsEmbedded !== true) issues.push('FONTS_EMBEDDED_REQUIRED');
    num('ppi', p.ppi, 72, 2400);
    num('minLineMm', p.minLineMm, 0.01, 10);
    if (typeof p.marks !== 'boolean') issues.push('marks');
    if (!['sRGB', 'CMYK'].includes(p.colorSpace ?? '')) issues.push('colorSpace');
  }
  if (p.testPrint !== undefined) {
    if (p.kind !== 'print' || !p.testPrint || typeof p.testPrint !== 'object') {
      issues.push('TEST_PRINT_PROFILE_INVALID');
    } else {
      num('testPrint.coverSpineMm', p.testPrint.coverSpineMm, 0, 100);
      if (typeof p.testPrint.blankBacks !== 'boolean') issues.push('testPrint.blankBacks');
      if (!p.label.startsWith('Тестовый профиль VEGA')) issues.push('TEST_PRINT_LABEL_REQUIRED');
      if (
        p.pdfX !== null ||
        p.colorSpace !== 'sRGB' ||
        p.icc.name !== null ||
        p.icc.sha256 !== null ||
        p.outputIntent !== null ||
        p.maxInkPercent !== null ||
        Object.values(p.printer).some((value) => value !== null)
      )
        issues.push('TEST_PRINT_REQUIREMENT_UNSUPPORTED');
      if (
        p.size.widthMm !== Number(p.size.trimWidthMm) + 2 * Number(p.size.bleedMm) ||
        p.size.heightMm !== Number(p.size.trimHeightMm) + 2 * Number(p.size.bleedMm)
      )
        issues.push('TEST_PRINT_BLEED_GEOMETRY');
    }
  }
  if (p.digitalImage !== undefined) {
    const image = p.digitalImage;
    if (p.kind !== 'digital' || !image || !['png', 'jpeg', 'webp'].includes(image.format)) {
      issues.push('DIGITAL_IMAGE_PROFILE_INVALID');
    } else {
      for (const key of ['widthPx', 'heightPx'] as const) {
        num('digitalImage.' + key, image[key], 1, 16000);
        if (!Number.isInteger(image[key])) issues.push('digitalImage.' + key);
      }
    }
  }
  if (p.kind === 'print' && p.testPrint === undefined) {
    if (!['PDF/X-1a:2001', 'PDF/X-4:2010'].includes(p.pdfX ?? '')) issues.push('pdfX');
    str('icc.name', p.icc.name);
    if (!/^[0-9a-f]{64}$/.test(p.icc.sha256 ?? '')) issues.push('icc.sha256');
    str('outputIntent', p.outputIntent);
    num('maxInkPercent', p.maxInkPercent, 1, 400);
    str('printer.name', p.printer.name);
    str('printer.specificationVersion', p.printer.specificationVersion);
    if (
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(p.printer.evidenceAssetVersionId ?? '')
    )
      issues.push('printer.evidenceAssetVersionId');
  }
  if (p.kind === 'print' && p.ppi !== null && p.ppi < 300) issues.push('PRINT_PPI_BELOW_300');
  if (typeof p.media.enabled !== 'boolean') issues.push('media.enabled');
  if (p.kind === 'media' && !p.media.enabled) issues.push('MEDIA_CONSTRAINTS_REQUIRED');
  if (p.media.enabled) {
    num('media.maxDurationSeconds', p.media.maxDurationSeconds, 0.001, 86400);
    for (const key of ['widthPx', 'heightPx'] as const) {
      num('media.' + key, p.media[key], 2, 8192);
      if (p.media[key] !== null && (!Number.isInteger(p.media[key]) || p.media[key]! % 2))
        issues.push('media.' + key + '.even');
    }
    num('media.fpsNum', p.media.fpsNum, 1, 120000);
    num('media.fpsDen', p.media.fpsDen, 1, 1001);
    if (!Number.isInteger(p.media.fpsNum) || !Number.isInteger(p.media.fpsDen))
      issues.push('MEDIA_RATIONAL_FPS_REQUIRED');
    if (p.media.videoCodec !== 'h264') issues.push('media.videoCodec');
    if (![44100, 48000].includes(p.media.audioSampleRate ?? 0))
      issues.push('media.audioSampleRate');
  }
  return {
    issues: [...new Set(issues)],
    configurationReady: issues.length === 0,
    printReady: false as const,
  };
}
