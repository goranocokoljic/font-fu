// node --test scripts/reference-library/webview-fixture.test.mjs — the committed font the
// webview refuses is what its script builds: the donor face without the OS/2 table.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { classify, sfntTables } from './sfnt.mjs';
import { DONOR, OUTPUT, build, faceTables } from './webview-fixture.mjs';

test('the committed fixture is what the script builds, with its licence', () => {
  const committed = readFileSync(OUTPUT);
  assert.ok(committed.equals(build()));
  assert.ok(existsSync(join(dirname(OUTPUT), 'OFL.txt')));
});

test('only the OS/2 table is missing', () => {
  const donor = faceTables(readFileSync(DONOR), 1).map((t) => t.tag);
  const font = readFileSync(OUTPUT);
  assert.equal(classify(font), 'ttf');
  assert.deepEqual(
    sfntTables(font),
    donor.filter((t) => t !== 'OS/2'),
  );
  assert.equal(donor.length, sfntTables(font).length + 1);
});
