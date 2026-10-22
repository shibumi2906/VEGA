import { safePath } from '../comics/lettering.js';
export type ProductKind = 'cover' | 'poster' | 'clothing' | 'mug' | 'sticker' | 'puzzle';
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface ProductObject extends Rect {
  id: string;
  kind: 'path' | 'image' | 'text';
  path: string;
  text: string;
  font: 'DroidSansMono' | 'NotoNaskhArabic';
  fontSizeMm: number;
  fill: string;
  stroke: string;
  strokeMm: number;
  assetVersionId: string | null;
  alt: string;
}
export interface ProductDocument {
  schemaVersion: 1;
  title: string;
  template: ProductKind;
  widthMm: number;
  heightMm: number;
  displayUnit: 'mm' | 'in';
  profile: {
    name: string;
    ppi: number;
    icc: 'sRGB' | 'CMYK';
    mirror: boolean;
    bleedMm: number;
    trim: Rect;
    safe: Rect;
    print: Rect;
    cutPath: string;
  };
  objects: ProductObject[];
}
export const toMillimetres = (value: number, unit: 'mm' | 'in') =>
  unit === 'in' ? value * 25.4 : value;
export const fromMillimetres = (value: number, unit: 'mm' | 'in') =>
  unit === 'in' ? value / 25.4 : value;
export function productTemplate(template: ProductKind): ProductDocument {
  const dims: Record<ProductKind, [number, number]> = {
    cover: [306, 216],
    poster: [303, 426],
    clothing: [300, 400],
    mug: [220, 95],
    sticker: [106, 106],
    puzzle: [426, 303],
  };
  const [width, height] = dims[template],
    bleed = template === 'mug' || template === 'clothing' ? 0 : 3,
    rect = { x: bleed, y: bleed, width: width - 2 * bleed, height: height - 2 * bleed };
  return {
    schemaVersion: 1,
    title: template,
    template,
    widthMm: width,
    heightMm: height,
    displayUnit: 'mm',
    profile: {
      name: 'Local RGB flat template v1',
      ppi: 300,
      icc: 'sRGB',
      mirror: false,
      bleedMm: bleed,
      trim: { ...rect },
      safe: { x: rect.x + 5, y: rect.y + 5, width: rect.width - 10, height: rect.height - 10 },
      print: { ...rect },
      cutPath: `M ${rect.x} ${rect.y} L ${rect.x + rect.width} ${rect.y} L ${rect.x + rect.width} ${rect.y + rect.height} L ${rect.x} ${rect.y + rect.height} Z`,
    },
    objects: [],
  };
}
export function validateProduct(d: ProductDocument) {
  if (
    d.schemaVersion !== 1 ||
    !d.title?.trim() ||
    d.title.length > 300 ||
    !['cover', 'poster', 'clothing', 'mug', 'sticker', 'puzzle'].includes(d.template) ||
    !['mm', 'in'].includes(d.displayUnit) ||
    ![d.widthMm, d.heightMm].every((n) => Number.isFinite(n) && n >= 10 && n <= 2000) ||
    !d.profile ||
    !Array.isArray(d.objects) ||
    d.objects.length > 1000
  )
    throw new Error('PRODUCT_DOCUMENT_INVALID');
  const p = d.profile;
  if (
    !p.name?.trim() ||
    p.name.length > 300 ||
    !Number.isInteger(p.ppi) ||
    p.ppi < 72 ||
    p.ppi > 1200 ||
    !['sRGB', 'CMYK'].includes(p.icc) ||
    typeof p.mirror !== 'boolean' ||
    !Number.isFinite(p.bleedMm) ||
    p.bleedMm < 0 ||
    p.bleedMm > 100
  )
    throw new Error('PRODUCT_PROFILE_INVALID');
  const rect = (r: Rect) =>
    r &&
    [r.x, r.y, r.width, r.height].every(Number.isFinite) &&
    r.x >= 0 &&
    r.y >= 0 &&
    r.width > 0 &&
    r.height > 0 &&
    r.x + r.width <= d.widthMm + 0.001 &&
    r.y + r.height <= d.heightMm + 0.001;
  if (
    ![p.trim, p.safe, p.print].every(rect) ||
    p.trim.x < p.bleedMm ||
    p.trim.y < p.bleedMm ||
    p.trim.x + p.trim.width > d.widthMm - p.bleedMm + 0.001 ||
    p.trim.y + p.trim.height > d.heightMm - p.bleedMm + 0.001
  )
    throw new Error('PRODUCT_MASK_INVALID');
  safePath(p.cutPath);
  const ids = new Set<string>();
  for (const o of d.objects) {
    if (
      !/^[a-f0-9-]{36}$/i.test(o.id) ||
      ids.has(o.id) ||
      !['path', 'image', 'text'].includes(o.kind) ||
      ![o.x, o.y, o.width, o.height, o.fontSizeMm, o.strokeMm].every(Number.isFinite) ||
      o.width <= 0 ||
      o.height <= 0 ||
      Math.abs(o.x) > 2000 ||
      Math.abs(o.y) > 2000 ||
      o.width > 4000 ||
      o.height > 4000 ||
      o.fontSizeMm <= 0 ||
      o.fontSizeMm > 200 ||
      o.strokeMm < 0 ||
      o.strokeMm > 20 ||
      !['DroidSansMono', 'NotoNaskhArabic'].includes(o.font) ||
      !/^#[a-f0-9]{6}$/i.test(o.stroke) ||
      !/^none$|^#[a-f0-9]{6}$/i.test(o.fill) ||
      typeof o.text !== 'string' ||
      o.text.length > 4000 ||
      typeof o.alt !== 'string' ||
      o.alt.length > 1000 ||
      (o.kind === 'image' && (!/^[a-f0-9-]{36}$/i.test(o.assetVersionId ?? '') || !o.alt.trim()))
    )
      throw new Error('PRODUCT_OBJECT_INVALID');
    safePath(o.path);
    ids.add(o.id);
  }
}
export function productIssues(d: ProductDocument) {
  const p = d.profile.print,
    s = d.profile.safe;
  const issues: { objectId: string; code: string }[] = [];
  for (const o of d.objects) {
    if (o.x < p.x || o.y < p.y || o.x + o.width > p.x + p.width || o.y + o.height > p.y + p.height)
      issues.push({ objectId: o.id, code: 'OUTSIDE_PRINT_AREA' });
    if (o.x < s.x || o.y < s.y || o.x + o.width > s.x + s.width || o.y + o.height > s.y + s.height)
      issues.push({ objectId: o.id, code: 'OUTSIDE_SAFE_AREA' });
  }
  return issues;
}
export function productSvg(
  d: ProductDocument,
  resources: Record<string, string> = {},
  artifactType: 'production' | 'mockup' = 'production',
) {
  validateProduct(d);
  const esc = (s: string) =>
    s.replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
    );
  const objects = d.objects
    .map((o) => {
      if (o.kind === 'image') {
        const bytes = resources[o.assetVersionId!];
        if (!bytes || !/^[A-Za-z0-9+/=]+$/.test(bytes))
          throw new Error('PRODUCT_RESOURCE_REQUIRED');
        return `<image x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" href="data:image/png;base64,${bytes}"><title>${esc(o.alt)}</title></image>`;
      }
      if (o.kind === 'text')
        return `<svg x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}"><text class="product-text" x="${o.fontSizeMm * 0.2}" y="${o.fontSizeMm * 1.4}" font-size="${o.fontSizeMm}" font-family="${o.font === 'DroidSansMono' ? 'StudioMono' : 'StudioArabic'}">${esc(o.text)}</text></svg>`;
      return `<svg x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" viewBox="0 0 ${o.width} ${o.height}"><path d="${esc(o.path)}" fill="${o.fill}" stroke="${o.stroke}" stroke-width="${o.strokeMm}"/></svg>`;
    })
    .join('');
  const r = d.profile.print;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${d.widthMm}mm" height="${d.heightMm}mm" viewBox="0 0 ${d.widthMm} ${d.heightMm}"><title>${esc(d.title)} — ${artifactType}</title><defs><clipPath id="print-mask"><rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}"/></clipPath><path id="cut-mask" d="${esc(d.profile.cutPath)}"/></defs><g clip-path="url(#print-mask)"><g${d.profile.mirror ? ` transform="translate(${2 * r.x + r.width} 0) scale(-1 1)"` : ''}>${objects}</g></g>${artifactType === 'mockup' ? `<rect width="${d.widthMm}" height="${d.heightMm}" fill="none" stroke="#777777"/><text x="10" y="${d.heightMm - 10}" font-size="6" fill="#aa0000">MOCKUP — NOT FOR PRODUCTION</text>` : ''}</svg>`;
}
