// The plural fixture (E59.1, ADR 0030) against `Intl.PluralRules`, the rule the
// window counts by. `shell_text.rs` proves the shell's `count` against the same
// file, so the menu and the window cannot disagree.
import { describe, expect, it } from 'vitest';
import plurals from '../../../../fixtures/plural-rules/cases.json';
import localeMatch from '../../../../fixtures/locale-match/cases.json';
import { matchLocale } from '.';

const cases = plurals.cases as [string, number, string][];
const NUMBERS = [...Array.from({ length: 201 }, (_, i) => i), 1000, 1_000_000];
/** Every language of E59, by catalog tag. */
const LANGUAGES = ['en', 'de', 'es', 'fr', 'it', 'pt-br', 'pt-pt', 'sr-latn', 'hr'];

describe('the plural fixture', () => {
  it('has every language of the epic and every number from 0 to 200, 1,000 and 1,000,000', () => {
    for (const tag of LANGUAGES) {
      const numbers = cases.filter(([t]) => t === tag).map(([, n]) => n);
      expect(numbers, tag).toEqual(NUMBERS);
    }
    expect(new Set(cases.map(([t]) => t))).toEqual(new Set(LANGUAGES));
  });

  it('names the form Intl.PluralRules picks, for every row', () => {
    const wrong = cases.filter(([tag, n, form]) => new Intl.PluralRules(tag).select(n) !== form);
    expect(wrong).toEqual([]);
  });

  it('holds the rules the epic names', () => {
    const form = (tag: string, n: number) => cases.find(([t, m]) => t === tag && m === n)?.[2];
    expect([0, 1, 2].map((n) => form('de', n))).toEqual(['other', 'one', 'other']);
    expect(form('es', 1_000_000)).toBe('many');
    expect([0, 1, 2].map((n) => form('fr', n))).toEqual(['one', 'one', 'other']);
    // Portuguese of Brazil counts 0 as one (CLDR); the fixture follows Intl.
    expect(form('pt-br', 0)).toBe('one');
    expect(form('pt-pt', 0)).toBe('other');
    for (const tag of ['sr-latn', 'hr']) {
      expect(
        [1, 21, 31].map((n) => form(tag, n)),
        tag,
      ).toEqual(['one', 'one', 'one']);
      expect(
        [2, 4, 22, 24].map((n) => form(tag, n)),
        tag,
      ).toEqual(['few', 'few', 'few', 'few']);
      expect(
        [5, 11, 12, 14, 111].map((n) => form(tag, n)),
        tag,
      ).toEqual(Array(5).fill('other'));
    }
  });
});

describe('matchLocale', () => {
  it('finds the catalog of every case of the shared fixture', () => {
    for (const { tag, catalogs, expected } of localeMatch.cases) {
      expect(matchLocale(tag, catalogs) ?? null, `${tag} among ${catalogs.join()}`).toBe(expected);
    }
  });
});
