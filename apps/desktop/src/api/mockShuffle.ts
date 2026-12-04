// The shuffled order of the mock (E62.3): the TypeScript twin of `shuffle_rank` and
// `shuffle_by_name` in fm-api. `fixtures/shuffle/cases.json` runs against both, so the
// app, the Rust MockApi and this mock give one order for one seed.

const UTF8 = new TextEncoder();

/**
 * The place of one item in a shuffled order: FNV-1a (32-bit) over the seed's four
 * little-endian bytes and the id's UTF-8 bytes, then the MurmurHash3 finalizer.
 */
export function shuffleRank(seed: number, id: string): number {
  let h = 0x811c9dc5;
  const s = seed >>> 0;
  const bytes = [s & 0xff, (s >>> 8) & 0xff, (s >>> 16) & 0xff, s >>> 24, ...UTF8.encode(id)];
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** `rows` shuffled with `seed` by each row's name, ties by name (byte order, as Rust). */
export function shuffleByName<T>(seed: number, rows: T[], name: (row: T) => string): T[] {
  const keyed = rows.map((row) => ({ row, name: name(row), rank: shuffleRank(seed, name(row)) }));
  keyed.sort((a, b) => a.rank - b.rank || compareBytes(a.name, b.name));
  return keyed.map((k) => k.row);
}

/** Compares two strings by their UTF-8 bytes, as Rust's `str` order does. */
export function compareBytes(a: string, b: string): number {
  const x = UTF8.encode(a);
  const y = UTF8.encode(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return x.length - y.length;
}
