"""Bundled OpenType cmap coverage; no host font fallback or optional dependencies."""
import hashlib
import json
from pathlib import Path
import struct


def codepoints(data):
    u16 = lambda offset: struct.unpack_from('>H', data, offset)[0]
    u32 = lambda offset: struct.unpack_from('>I', data, offset)[0]
    cmap = None
    for index in range(u16(4)):
        offset = 12 + index * 16
        if data[offset:offset + 4] == b'cmap':
            cmap = u32(offset + 8)
    if cmap is None:
        raise ValueError('FONT_CMAP_MISSING')
    points = set()
    for index in range(u16(cmap + 2)):
        offset = cmap + u32(cmap + 8 + index * 8)
        if u16(offset) == 12:
            for group in range(u32(offset + 12)):
                at = offset + 16 + group * 12
                start, end, glyph = struct.unpack_from('>III', data, at)
                points.update(cp for cp in range(start, min(end, 0x10FFFF) + 1) if glyph + cp - start)
        if u16(offset) == 4:
            count = u16(offset + 6) // 2
            end_at = offset + 14
            start_at = end_at + count * 2 + 2
            delta_at = start_at + count * 2
            range_at = delta_at + count * 2
            for seg in range(count):
                delta = struct.unpack_from('>h', data, delta_at + seg * 2)[0]
                distance = u16(range_at + seg * 2)
                for cp in range(u16(start_at + seg * 2), min(u16(end_at + seg * 2), 65534) + 1):
                    raw = u16(range_at + seg * 2 + distance + (cp - u16(start_at + seg * 2)) * 2) if distance else cp
                    if raw and (raw + delta) & 65535:
                        points.add(cp)
    return points


def check_text(text, root):
    root = Path(root)
    fonts = []
    points = set()
    for name in ('manifest.json', 'localization-manifest.json'):
        fonts.extend(json.loads((root / name).read_text(encoding='utf-8'))['fonts'])
    for font in fonts:
        data = (root / font['file']).read_bytes()
        if hashlib.sha256(data).hexdigest() != font['sha256']:
            raise ValueError('FONT_HASH_MISMATCH')
        if not (root / font['licenseFile']).read_bytes():
            raise ValueError('FONT_LICENSE_MISSING')
        points.update(codepoints(data))
    return sorted({ord(c) for c in text if ord(c) not in (9, 10, 13, 0x200C, 0x200D)} - points)
