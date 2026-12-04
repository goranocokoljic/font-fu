import { describe, expect, it } from 'vitest';
import {
  ariaSort,
  COLUMNS,
  cycleSort,
  directionKey,
  dateText,
  defaultTable,
  formatBadges,
  licenseBadges,
  openLicenseName,
  moveColumn,
  normalizeTable,
  orderOf,
  SORT_COLUMNS,
  SORT_GROUPS,
  toggleColumn,
  visibleColumns,
  weightPosition,
  weightRangeText,
} from './columns';

const ids = (cols: { id: string }[]) => cols.map((c) => c.id);

describe('detail list columns', () => {
  it("has the spec's columns in the spec's order", () => {
    expect(COLUMNS.map((c) => c.label)).toEqual([
      'Activation',
      'Name',
      'Styles',
      'Style',
      'Weight',
      'Format',
      'Version',
      'Manufacturer',
      'Rating',
      'Location',
      'License',
      'Date added',
      'Tags',
      'Notes',
    ]);
    expect(ids(visibleColumns(defaultTable()))).toEqual(COLUMNS.map((c) => c.id));
  });

  it('sorts ascending, then descending, then back to the default order', () => {
    let t = cycleSort(defaultTable(), 'version');
    expect(orderOf(t)).toEqual({ by: 'version', descending: false });
    expect(ariaSort(t, 'version')).toBe('ascending');
    expect(ariaSort(t, 'name')).toBe('none');
    t = cycleSort(t, 'version');
    expect(orderOf(t)).toEqual({ by: 'version', descending: true });
    expect(ariaSort(t, 'version')).toBe('descending');
    t = cycleSort(t, 'version');
    expect(orderOf(t)).toBeNull();
    // Another column starts ascending again.
    t = cycleSort(cycleSort(t, 'tags'), 'added');
    expect(orderOf(t)).toEqual({ by: 'dateAdded', descending: false });
  });

  it('leaves the order alone for the Notes column, which does not sort', () => {
    const sorted = cycleSort(defaultTable(), 'version');
    expect(cycleSort(sorted, 'notes')).toEqual(sorted);
    expect(cycleSort(defaultTable(), 'notes').sort).toBeNull();
    // A saved sort by notes (hand-edited) is no sort.
    expect(normalizeTable({ sort: { column: 'notes', descending: true } }).sort).toBeNull();
    expect(orderOf({ ...defaultTable(), sort: { column: 'notes', descending: false } })).toBeNull();
  });

  it('marks only the clicked column as sorted when two share a sort key', () => {
    const t = cycleSort(defaultTable(), 'weightLine');
    expect(orderOf(t)?.by).toBe('weight');
    expect(ariaSort(t, 'weightLine')).toBe('ascending');
    expect(ariaSort(t, 'weightRange')).toBe('none');
  });

  it('moves a column to any position, clamped', () => {
    let t = moveColumn(defaultTable(), 'tags', 0);
    expect(t.order.slice(0, 2)).toEqual(['tags', 'activation']);
    t = moveColumn(t, 'tags', 99);
    expect(t.order.at(-1)).toBe('tags');
    expect(t.order).toHaveLength(COLUMNS.length);
  });

  it('hides and shows columns, but never the name', () => {
    let t = toggleColumn(defaultTable(), 'location');
    expect(ids(visibleColumns(t))).not.toContain('location');
    t = toggleColumn(t, 'name');
    expect(ids(visibleColumns(t))).toContain('name');
    t = toggleColumn(t, 'location');
    expect(ids(visibleColumns(t))).toContain('location');
  });

  it('sorts by rating highest first, then lowest first, then the default order (E60.3)', () => {
    let t = cycleSort(defaultTable(), 'rating');
    expect(orderOf(t)).toEqual({ by: 'rating', descending: true });
    expect(ariaSort(t, 'rating')).toBe('descending');
    t = cycleSort(t, 'rating');
    expect(orderOf(t)).toEqual({ by: 'rating', descending: false });
    expect(ariaSort(t, 'rating')).toBe('ascending');
    t = cycleSort(t, 'rating');
    expect(orderOf(t)).toBeNull();
    // From another column's sort, the first click is highest first too.
    expect(orderOf(cycleSort(cycleSort(defaultTable(), 'version'), 'rating'))).toEqual({
      by: 'rating',
      descending: true,
    });
  });

  it('gives a table saved before the Rating column the column once, after the manufacturer', () => {
    // A setup saved before E60.3: the user moved Manufacturer first and hid Location.
    const before = COLUMNS.map((c) => c.id).filter((id) => id !== 'rating');
    const saved = {
      order: ['manufacturer', ...before.filter((id) => id !== 'manufacturer')],
      hidden: ['location'],
      sort: { column: 'version', descending: true },
      stripSizePx: null,
    };
    const t = normalizeTable(saved);
    expect(t.order.slice(0, 2)).toEqual(['manufacturer', 'rating']);
    expect(t.order.filter((id) => id === 'rating')).toHaveLength(1);
    expect(t.hidden).toEqual(['location']);
    expect(t.sort).toEqual({ column: 'version', descending: true });
    // Once saved with it, the user's choices stand: hidden or moved, it stays so.
    const hidden = toggleColumn(moveColumn(t, 'rating', 5), 'rating');
    const again = normalizeTable(JSON.parse(JSON.stringify(hidden)));
    expect(again.order.indexOf('rating')).toBe(5);
    expect(again.hidden).toContain('rating');
    expect(ids(visibleColumns(again))).not.toContain('rating');
    // The default setup has it shown, right after the manufacturer.
    const d = defaultTable();
    expect(d.order.indexOf('rating')).toBe(d.order.indexOf('manufacturer') + 1);
  });

  it('repairs a damaged saved configuration', () => {
    const t = normalizeTable({
      order: ['tags', 'bogus', 'tags', 'name'],
      hidden: ['name', 'version', 'nope', 'version'],
      sort: { column: 'nope', descending: true },
      stripSizePx: 9999,
    });
    // The saved order stays (tags before name); missing columns come back at their default place.
    expect(t.order.indexOf('tags')).toBeLessThan(t.order.indexOf('name'));
    expect(t.order[0]).toBe('activation');
    expect([...t.order].sort()).toEqual(COLUMNS.map((c) => c.id).sort());
    expect(t.hidden).toEqual(['version']);
    expect(t.sort).toBeNull();
    expect(t.stripSizePx).toBe(300);
    expect(normalizeTable('garbage')).toEqual(defaultTable());
    expect(normalizeTable({ sort: { column: 'version' } }).sort).toEqual({
      column: 'version',
      descending: false,
    });
  });

  it('reads the API values as cells', () => {
    expect(formatBadges(['ttf', 'ttc', 'woff2'], true, true)).toEqual([
      'TT',
      'WF',
      'Variable',
      'Color',
    ]);
    expect(formatBadges(['otf'], false)).toEqual(['OT']);
    expect(licenseBadges({ declaredLicense: 'web', openLicense: 'ofl' })).toEqual([
      'Web',
      'Open license',
    ]);
    expect(licenseBadges({ declaredLicense: null, openLicense: 'apache' })).toEqual([
      'Open license',
    ]);
    expect(licenseBadges({ declaredLicense: 'trial', openLicense: null })).toEqual(['Trial']);
    expect(licenseBadges({})).toEqual([]);
    expect(openLicenseName('ufl')).toBe('Ubuntu Font Licence');
    expect(openLicenseName(null)).toBe('');
    expect(weightRangeText({ min: 100, max: 900 })).toBe('100–900');
    expect(weightRangeText({ min: 400, max: 400 })).toBe('400');
    expect(weightRangeText(null)).toBe('');
    expect([weightPosition(100), weightPosition(550), weightPosition(1000)]).toEqual([0, 50, 100]);
    expect(weightPosition(1)).toBe(0);
    expect(dateText('2026-10-01T23:30:00Z', 'en-US')).toBe('Oct 1, 2026');
    expect(dateText('not a date', 'en-US')).toBe('');
  });
});

describe('Shuffle and the Sort menu (E62.4)', () => {
  it('a shuffled table asks for the shuffle with its seed, and has no sort arrow', () => {
    const t = { ...cycleSort(defaultTable(), 'version'), sort: null, shuffle: true };
    expect(orderOf(t, 42)).toEqual({ by: 'shuffle', seed: 42 });
    expect(ariaSort(t, 'version')).toBe('none');
    expect(orderOf({ ...t, shuffle: false }, 42)).toBeNull();
  });

  it('a header click leaves Shuffle and sorts by its column', () => {
    const t = { ...defaultTable(), shuffle: true };
    const clicked = cycleSort(t, 'version');
    expect(clicked.shuffle).toBe(false);
    expect(orderOf(clicked, 42)).toEqual({ by: 'version', descending: false });
    // A column that does not sort changes nothing, Shuffle included.
    expect(cycleSort(t, 'notes')).toEqual(t);
  });

  it('keeps Shuffle over a restart as a view preference, without a sort', () => {
    expect(normalizeTable({ shuffle: true, sort: { column: 'name' } })).toMatchObject({
      shuffle: true,
      sort: null,
    });
    expect(normalizeTable({ shuffle: 'yes' }).shuffle).toBe(false);
    expect(defaultTable().shuffle).toBe(false);
  });

  it('puts every key of the menu in exactly one group', () => {
    const grouped = SORT_GROUPS.flatMap((g) => g.ids);
    expect([...grouped].sort()).toEqual([...SORT_COLUMNS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it('names the directions by the API key, so Style reads as Weight', () => {
    expect(directionKey('name', false)).toBe('home.sort.direction.name.asc');
    expect(directionKey('added', true)).toBe('home.sort.direction.dateAdded.desc');
    expect(directionKey('weightLine', true)).toBe(directionKey('weightRange', true));
  });
});
