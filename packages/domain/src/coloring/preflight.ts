import type { ColoringDocument } from './index.js';
export interface ColoringIssue {
  code: string;
  objectId: string | null;
  location: { x: number; y: number };
  expected: unknown;
  actual: unknown;
}
export function coloringPreflight(d: ColoringDocument): ColoringIssue[] {
  const issues: ColoringIssue[] = [];
  for (const o of d.objects) {
    const tokens = o.path.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) ?? [];
    const location = { x: Number(tokens[1] ?? 0), y: Number(tokens[2] ?? 0) };
    const add = (code: string, expected: unknown, actual: unknown) =>
      issues.push({ code, objectId: o.id, location, expected, actual });
    if (o.strokeMm < d.profile.minLineMm) add('LINE_TOO_THIN', d.profile.minLineMm, o.strokeMm);
    if (o.fill !== 'none' && o.fill.toLowerCase() !== '#ffffff')
      add('FILLED_AREA', 'none or white', o.fill);
    let closed = true,
      open = false;
    for (const token of tokens) {
      if (token === 'M' || token === 'm') {
        if (open) closed = false;
        open = true;
      }
      if (token === 'Z' || token === 'z') open = false;
    }
    if (open || !closed) add('OPEN_REGION', 'closed subpaths', 'open');
    // Exact local polygon profile. Curves/relative paths need explicit geometry review.
    if (tokens.some((t) => /^[A-Za-z]$/.test(t) && !['M', 'L', 'Z'].includes(t))) {
      add('GEOMETRY_REVIEW_REQUIRED', 'absolute M/L/Z polygon', 'curve/relative command');
      continue;
    }
    const points: { x: number; y: number }[] = [];
    let at = 0,
      command = '';
    while (at < tokens.length) {
      const token = tokens[at]!;
      if (/^[A-Za-z]$/.test(token)) {
        command = token;
        at++;
        continue;
      }
      if (
        !['M', 'L'].includes(command) ||
        at + 1 >= tokens.length ||
        !/^[+\d.-]/.test(tokens[at + 1]!)
      ) {
        add('PATH_INVALID', 'coordinate pair', token);
        break;
      }
      points.push({ x: +token, y: +tokens[at + 1]! });
      at += 2;
    }
    if (points.length < 3) add('REGION_TOO_SMALL', 'at least 3 vertices', points.length);
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!,
        q = points[(i + 1) % points.length]!;
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length > 0 && length < d.profile.minDetailMm)
        add('DETAIL_TOO_SMALL', d.profile.minDetailMm, length);
      if (
        p.x - o.strokeMm / 2 < d.profile.marginMm ||
        p.y - o.strokeMm / 2 < d.profile.marginMm ||
        p.x + o.strokeMm / 2 > d.widthMm - d.profile.marginMm ||
        p.y + o.strokeMm / 2 > d.heightMm - d.profile.marginMm
      )
        add('MARGIN_OVERFLOW', d.profile.marginMm, p);
    }
  }
  if (!d.objects.length)
    issues.push({
      code: 'NO_REGIONS',
      objectId: null,
      location: { x: 0, y: 0 },
      expected: 'line art',
      actual: 0,
    });
  for (const o of d.overlays)
    issues.push({
      code: 'RASTER_REGION_REVIEW_REQUIRED',
      objectId: o.id,
      location: { x: o.x, y: o.y },
      expected: 'human closed-region review',
      actual: 'raster overlay',
    });
  return issues;
}
