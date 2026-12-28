#!/usr/bin/env node
// webview-fixture.mjs — build the font under fixtures/webview/ that the core reads and
// draws and the text engine of a webview refuses (E65.5; fixtures/webview/README.md).
//
//   node scripts/reference-library/webview-fixture.mjs
//
// It takes the second face (Agdasima Regular, OFL, no Reserved Font Name) of the corpus's
// TTC and leaves its OS/2 table out; the data of every other table is unchanged. The
// output is committed; webview-fixture.test.mjs checks that it is what this builds.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures');
export const DONOR = join(FIXTURES, 'fonts', 'derived', 'agdasima', 'agdasima.ttc');
export const OUTPUT = join(FIXTURES, 'webview', 'agdasima', 'agdasima-no-os2.ttf');

/** The tables of face `index` of a TTC, in file order. */
export function faceTables(ttc, index) {
  const base = ttc.readUInt32BE(12 + 4 * index);
  return Array.from({ length: ttc.readUInt16BE(base + 4) }, (_, i) => {
    const rec = base + 12 + i * 16;
    const offset = ttc.readUInt32BE(rec + 8);
    return {
      tag: ttc.toString('latin1', rec, rec + 4),
      data: ttc.subarray(offset, offset + ttc.readUInt32BE(rec + 12)),
    };
  });
}

/** A TrueType file of these tables, each at a 4-byte boundary with its checksum. */
export function packSfnt(tables) {
  const n = tables.length;
  const power = Math.floor(Math.log2(n));
  const header = Buffer.alloc(12 + n * 16);
  header.writeUInt32BE(0x00010000, 0);
  header.writeUInt16BE(n, 4);
  header.writeUInt16BE(16 * 2 ** power, 6);
  header.writeUInt16BE(power, 8);
  header.writeUInt16BE(16 * (n - 2 ** power), 10);
  const parts = [header];
  let at = header.length;
  tables.forEach(({ tag, data }, i) => {
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
    let sum = 0;
    for (let k = 0; k < padded.length; k += 4) sum = (sum + padded.readUInt32BE(k)) >>> 0;
    const rec = 12 + i * 16;
    header.write(tag, rec, 'latin1');
    header.writeUInt32BE(sum, rec + 4);
    header.writeUInt32BE(at, rec + 8);
    header.writeUInt32BE(data.length, rec + 12);
    parts.push(padded);
    at += padded.length;
  });
  return Buffer.concat(parts);
}

/** The fixture: the donor's regular face without its OS/2 table. */
export function build() {
  return packSfnt(faceTables(readFileSync(DONOR), 1).filter((t) => t.tag !== 'OS/2'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(OUTPUT, build());
  console.log(`webview-fixture: wrote ${OUTPUT}`);
}
