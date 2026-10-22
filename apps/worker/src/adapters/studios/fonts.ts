/** Read Unicode cmap formats 4/12 from bundled TrueType fonts; no host-font fallback. */
export function fontCodepoints(font: Buffer) {
  const points = new Set<number>();
  let cmap = 0;
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + i * 16;
    if (font.toString('ascii', at, at + 4) === 'cmap') cmap = font.readUInt32BE(at + 8);
  }
  if (!cmap) throw new Error('FONT_CMAP_MISSING');
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const sub = cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4),
      format = font.readUInt16BE(sub);
    if (format === 12) {
      const groups = font.readUInt32BE(sub + 12);
      for (let g = 0; g < groups; g++) {
        const at = sub + 16 + g * 12,
          start = font.readUInt32BE(at),
          end = font.readUInt32BE(at + 4),
          glyph = font.readUInt32BE(at + 8);
        for (let cp = start; cp <= end && cp <= 0x10ffff; cp++)
          if (glyph + cp - start) points.add(cp);
      }
    }
    if (format === 4) {
      const n = font.readUInt16BE(sub + 6) / 2,
        endAt = sub + 14,
        startAt = endAt + n * 2 + 2,
        deltaAt = startAt + n * 2,
        rangeAt = deltaAt + n * 2;
      for (let s = 0; s < n; s++) {
        const end = font.readUInt16BE(endAt + s * 2),
          start = font.readUInt16BE(startAt + s * 2),
          delta = font.readInt16BE(deltaAt + s * 2),
          range = font.readUInt16BE(rangeAt + s * 2);
        for (let cp = start; cp <= end && cp < 65535; cp++) {
          const at = rangeAt + s * 2 + range + (cp - start) * 2;
          const raw = range ? font.readUInt16BE(at) : cp;
          const glyph = raw ? (raw + delta) & 65535 : 0;
          if (glyph) points.add(cp);
        }
      }
    }
  }
  return points;
}
