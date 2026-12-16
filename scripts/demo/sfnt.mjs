// What a TTF or OTF file holds, read straight from its tables: the code points of its
// `cmap` and the axes of its `fvar`. Enough for the demo's checks (E64.5), which prove
// that the demo library claims nothing its files do not have. WOFF, WOFF2 and
// collections are not read: the demo library uses plain sfnt files only.

/** The offset of table `tag` in `buf`, or -1. Throws when `buf` is no TTF/OTF file. */
function tableOffset(buf, tag) {
  const version = buf.toString('latin1', 0, 4);
  if (version !== '\0\x01\0\0' && version !== 'OTTO' && version !== 'true')
    throw new Error(`not a TTF/OTF file (it starts ${JSON.stringify(version)})`);
  const numTables = buf.readUInt16BE(4);
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (buf.toString('latin1', rec, rec + 4) === tag) return buf.readUInt32BE(rec + 8);
  }
  return -1;
}

/** The code points `buf` (a TTF or OTF file) maps; throws when it has no Unicode cmap. */
export function cmapCodePoints(buf) {
  const u16 = (o) => buf.readUInt16BE(o);
  const u32 = (o) => buf.readUInt32BE(o);
  const cmap = tableOffset(buf, 'cmap');
  if (cmap < 0) throw new Error('no cmap table');
  const subtables = [];
  for (let i = 0; i < u16(cmap + 2); i++) {
    const rec = cmap + 4 + i * 8;
    const platform = u16(rec);
    const encoding = u16(rec + 2);
    const offset = cmap + u32(rec + 4);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (unicode) subtables.push({ format: u16(offset), offset });
  }
  const best = subtables.find((s) => s.format === 12) ?? subtables.find((s) => s.format === 4);
  if (!best) throw new Error('no Unicode cmap subtable of format 4 or 12');
  const points = new Set();
  const o = best.offset;
  if (best.format === 12) {
    for (let g = 0; g < u32(o + 12); g++) {
      const start = u32(o + 16 + g * 12);
      const end = u32(o + 20 + g * 12);
      for (let c = start; c <= end; c++)
        if (u32(o + 24 + g * 12) + (c - start) !== 0) points.add(c);
    }
    return points;
  }
  const segX2 = u16(o + 6);
  const ends = o + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const rangeOffsets = deltas + segX2;
  for (let s = 0; s < segX2 / 2; s++) {
    const end = u16(ends + s * 2);
    const start = u16(starts + s * 2);
    const delta = u16(deltas + s * 2);
    const ro = u16(rangeOffsets + s * 2);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let glyph;
      if (ro === 0) glyph = (c + delta) & 0xffff;
      else {
        glyph = u16(rangeOffsets + s * 2 + ro + (c - start) * 2);
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
      }
      if (glyph !== 0) points.add(c);
    }
  }
  return points;
}

/** The `fvar` axes of `buf` as `{ tag, min, default, max }`; empty for a static font. */
export function fvarAxes(buf) {
  const fvar = tableOffset(buf, 'fvar');
  if (fvar < 0) return [];
  const fixed = (o) => buf.readInt32BE(o) / 65536;
  const first = fvar + buf.readUInt16BE(fvar + 4);
  const count = buf.readUInt16BE(fvar + 8);
  const size = buf.readUInt16BE(fvar + 10);
  return Array.from({ length: count }, (_, i) => {
    const a = first + i * size;
    return {
      tag: buf.toString('latin1', a, a + 4),
      min: fixed(a + 4),
      default: fixed(a + 8),
      max: fixed(a + 12),
    };
  });
}
