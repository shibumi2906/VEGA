import { safePath } from '../comics/lettering.js';
export interface VectorObject {
  id: string;
  path: string;
  stroke: string;
  fill: string;
  strokeMm: number;
  colorNumber: string;
}
export interface RasterOverlay {
  id: string;
  assetVersionId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  alt: string;
}
export interface ColoringDocument {
  schemaVersion: 1;
  title: string;
  widthMm: number;
  heightMm: number;
  ppi: number;
  profile: {
    ageMin: number;
    ageMax: number;
    detail: 'simple' | 'medium' | 'detailed';
    marginMm: number;
    minLineMm: number;
    minDetailMm: number;
    sides: 'one' | 'two';
    instructions: string;
    character: string;
  };
  objects: VectorObject[];
  overlays: RasterOverlay[];
}
export function validateColoring(d: ColoringDocument) {
  if (
    d.schemaVersion !== 1 ||
    !d.title?.trim() ||
    d.title.length > 300 ||
    ![d.widthMm, d.heightMm].every((n) => Number.isFinite(n) && n >= 20 && n <= 1200) ||
    !Number.isInteger(d.ppi) ||
    d.ppi < 72 ||
    d.ppi > 1200 ||
    !d.profile ||
    !Array.isArray(d.objects) ||
    d.objects.length > 2000 ||
    !Array.isArray(d.overlays) ||
    d.overlays.length > 30
  )
    throw new Error('COLORING_DOCUMENT_INVALID');
  const p = d.profile;
  if (
    !Number.isInteger(p.ageMin) ||
    !Number.isInteger(p.ageMax) ||
    p.ageMin < 2 ||
    p.ageMax > 99 ||
    p.ageMin > p.ageMax ||
    !['simple', 'medium', 'detailed'].includes(p.detail) ||
    !['one', 'two'].includes(p.sides) ||
    ![p.marginMm, p.minLineMm, p.minDetailMm].every((n) => Number.isFinite(n) && n > 0) ||
    p.marginMm >= Math.min(d.widthMm, d.heightMm) / 2 ||
    p.minLineMm > 5 ||
    p.minDetailMm > 100 ||
    typeof p.instructions !== 'string' ||
    p.instructions.length > 4000 ||
    typeof p.character !== 'string' ||
    p.character.length > 1000
  )
    throw new Error('COLORING_PROFILE_INVALID');
  const ids = new Set<string>();
  const id = (s: string) => {
    if (!/^[a-f0-9-]{36}$/i.test(s) || ids.has(s)) throw new Error('COLORING_ID_INVALID');
    ids.add(s);
  };
  for (const o of d.objects) {
    id(o.id);
    safePath(o.path);
    if (
      !o.path.trim() ||
      !/^#[a-f0-9]{6}$/i.test(o.stroke) ||
      !/^none$|^#[a-f0-9]{6}$/i.test(o.fill) ||
      !Number.isFinite(o.strokeMm) ||
      o.strokeMm <= 0 ||
      o.strokeMm > 20 ||
      typeof o.colorNumber !== 'string' ||
      o.colorNumber.length > 20
    )
      throw new Error('COLORING_OBJECT_INVALID');
  }
  for (const o of d.overlays) {
    id(o.id);
    if (
      !/^[a-f0-9-]{36}$/i.test(o.assetVersionId) ||
      ![o.x, o.y, o.width, o.height, o.opacity].every(Number.isFinite) ||
      o.x < 0 ||
      o.y < 0 ||
      o.width <= 0 ||
      o.height <= 0 ||
      o.x + o.width > d.widthMm ||
      o.y + o.height > d.heightMm ||
      o.opacity < 0 ||
      o.opacity > 1 ||
      !o.alt?.trim() ||
      o.alt.length > 1000
    )
      throw new Error('COLORING_OVERLAY_INVALID');
  }
}
export function coloringTemplate(): ColoringDocument {
  return {
    schemaVersion: 1,
    title: 'Coloring',
    widthMm: 210,
    heightMm: 297,
    ppi: 300,
    profile: {
      ageMin: 5,
      ageMax: 8,
      detail: 'simple',
      marginMm: 10,
      minLineMm: 0.4,
      minDetailMm: 3,
      sides: 'one',
      instructions: 'Color the closed shapes.',
      character: 'Original geometric keeper',
    },
    objects: [],
    overlays: [],
  };
}
export function vectorEdit(
  d: ColoringDocument,
  command: { type: 'put'; object: VectorObject } | { type: 'erase'; id: string },
) {
  const next = structuredClone(d);
  if (command.type === 'erase') next.objects = next.objects.filter((o) => o.id !== command.id);
  else {
    const at = next.objects.findIndex((o) => o.id === command.object.id);
    if (at < 0) next.objects.push(structuredClone(command.object));
    else next.objects[at] = structuredClone(command.object);
  }
  validateColoring(next);
  return next;
}
export function coloringSvg(d: ColoringDocument, resources: Record<string, string> = {}) {
  validateColoring(d);
  const esc = (s: string) =>
    s.replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
    );
  const overlays = d.overlays
    .map((o) => {
      const bytes = resources[o.assetVersionId];
      if (!bytes || !/^[A-Za-z0-9+/=]+$/.test(bytes)) throw new Error('COLORING_RESOURCE_REQUIRED');
      return `<image x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" opacity="${o.opacity}" href="data:image/png;base64,${bytes}"><title>${esc(o.alt)}</title></image>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${d.widthMm}mm" height="${d.heightMm}mm" viewBox="0 0 ${d.widthMm} ${d.heightMm}"><title>${esc(d.title)}</title><desc>${esc(d.profile.instructions)}</desc>${overlays}${d.objects.map((o) => `<path id="v-${o.id}" d="${esc(o.path)}" stroke="${o.stroke}" stroke-width="${o.strokeMm}" fill="${o.fill}" stroke-linejoin="round"/>`).join('')}${d.objects
    .filter((o) => o.colorNumber)
    .map(
      (o, i) =>
        `<text x="${d.profile.marginMm}" y="${d.heightMm - d.profile.marginMm - 5 * i}" font-size="3">${esc(o.colorNumber)}</text>`,
    )
    .join('')}</svg>`;
}
