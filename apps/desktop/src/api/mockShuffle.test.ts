import { describe, expect, it } from 'vitest';
import cases from '../../../../fixtures/shuffle/cases.json';
import { createMockClient, sortFamilies } from './mock';
import { shuffleByName, shuffleRank } from './mockShuffle';
import type { FamilySummary } from './types';

// Only the id and the name are read by a shuffled order.
const rows = cases.families.map((f) => ({ id: f.id, name: f.name }) as FamilySummary);
const ids = (list: FamilySummary[]) => list.map((f) => f.id);

describe('the shuffled order of the mock (E62.3)', () => {
  it('gives the shared ranks', () => {
    for (const c of cases.ranks) expect(shuffleRank(c.seed, c.id), JSON.stringify(c)).toBe(c.rank);
  });

  it('orders the shared families and catalog names as the core does', () => {
    for (const c of cases.library) {
      expect(ids(sortFamilies(rows, { by: 'shuffle', seed: c.seed })), `seed ${c.seed}`).toEqual(
        c.expected,
      );
      // `descending` has no effect, and the input order none either.
      expect(
        ids(sortFamilies([...rows].reverse(), { by: 'shuffle', seed: c.seed, descending: true })),
      ).toEqual(c.expected);
    }
    const names = rows.map((f) => f.name);
    for (const c of cases.catalog)
      expect(
        shuffleByName(c.seed, names, (n) => n),
        `seed ${c.seed}`,
      ).toEqual(c.expected);
  });

  it('reads an absent seed as seed 0', () => {
    expect(ids(sortFamilies(rows, { by: 'shuffle' }))).toEqual(cases.library[0].expected);
    expect(cases.library[0].seed).toBe(0);
  });

  it('lists and searches shuffled, the same on every page, a filter keeping the order', async () => {
    const client = createMockClient();
    const order = { by: 'shuffle', seed: 7 } as const;
    const all = (await client.listFamilies({ order, page: { offset: 0, limit: 500 } })).items;
    expect(all.length).toBeGreaterThan(2);
    const paged = [
      ...(await client.listFamilies({ order, page: { offset: 0, limit: 2 } })).items,
      ...(await client.listFamilies({ order, page: { offset: 2, limit: 500 } })).items,
    ];
    expect(ids(paged)).toEqual(ids(all));
    const other = (await client.listFamilies({ order: { by: 'shuffle', seed: 8 } })).items;
    expect(ids(other)).not.toEqual(ids(all));

    const found = (await client.search({ query: '', order, page: { offset: 0, limit: 500 } }))
      .families;
    expect(found.map((h) => h.family.id)).toEqual(ids(all));
    const narrowed = (
      await client.search({
        query: '',
        filters: { variable: true },
        order,
        page: { offset: 0, limit: 500 },
      })
    ).families.map((h) => h.family.id);
    expect(narrowed.length).toBeGreaterThan(0);
    expect(narrowed.length).toBeLessThan(all.length);
    expect(narrowed).toEqual(ids(all).filter((id) => narrowed.includes(id)));
  });

  it('lists a catalog by name, or shuffled by the seed', async () => {
    const client = createMockClient();
    await client.setCatalogEnabled({ id: 'googleFonts', enabled: true });
    await client.refreshCatalog({ id: 'googleFonts' });
    const byName = (await client.listCatalogFamilies({ id: 'googleFonts' })).items.map(
      (f) => f.name,
    );
    expect(byName.length).toBeGreaterThan(2);
    const shuffled = (
      await client.listCatalogFamilies({ id: 'googleFonts', shuffle: 3 })
    ).items.map((f) => f.name);
    expect(shuffled).toEqual(shuffleByName(3, byName, (n) => n));
    expect(shuffled).not.toEqual(byName);
  });
});
