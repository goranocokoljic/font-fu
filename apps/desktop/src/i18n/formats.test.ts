import { afterEach, describe, expect, it } from 'vitest';
import { formatDate, formatNumber, formatRelativeTime, LOCALES, setLocale, t } from '.';

// E59.12: numbers, dates and "two hours ago" follow each language. One row per catalog: a
// number with thousands, one date and one relative time, as the language writes them. A
// catalog with no row fails the first test, so a new language says how it writes them.

const DAY = Date.UTC(2026, 9, 21, 12);
const NOW = Date.UTC(2026, 10, 15, 12);
const TWO_HOURS_AGO = NOW - 2 * 3_600_000;

const NNBSP = String.fromCharCode(0x202f);
const NBSP = String.fromCharCode(0xa0);

const FORMATS: Record<string, { number: string; date: string; ago: string }> = {
  en: { number: '1,234,567.5', date: 'October 21, 2026', ago: '2 hr. ago' },
  de: { number: '1.234.567,5', date: '21. Oktober 2026', ago: 'vor 2 Std.' },
  es: { number: '1.234.567,5', date: '21 de octubre de 2026', ago: 'hace 2 h' },
  fr: {
    number: `1${NNBSP}234${NNBSP}567,5`,
    date: '21 octobre 2026',
    ago: `il y a 2${NBSP}h`,
  },
  hr: { number: '1.234.567,5', date: '21. listopada 2026.', ago: 'prije 2 h' },
  it: { number: '1.234.567,5', date: '21 ottobre 2026', ago: '2 h fa' },
  'pt-br': { number: '1.234.567,5', date: '21 de outubro de 2026', ago: 'há 2 h' },
  'pt-pt': {
    number: `1${NBSP}234${NBSP}567,5`,
    date: '21 de outubro de 2026',
    ago: 'há 2 h',
  },
  'sr-latn': { number: '1.234.567,5', date: '21. oktobar 2026.', ago: 'pre 2 č.' },
};

afterEach(() => setLocale('en'));

describe('numbers, dates and relative times per language (E59.12)', () => {
  it('has a row for every catalog', () => {
    expect(Object.keys(FORMATS).sort()).toEqual([...LOCALES].sort());
  });

  for (const [tag, expected] of Object.entries(FORMATS)) {
    it(`${tag}: a number with thousands, a date and "two hours ago"`, () => {
      setLocale(tag);
      expect(formatNumber(1234567.5)).toBe(expected.number);
      expect(formatDate(DAY, { dateStyle: 'long', timeZone: 'UTC' })).toBe(expected.date);
      expect(formatRelativeTime(TWO_HOURS_AGO, NOW)).toBe(expected.ago);
      // A count inside a message is written the same way.
      expect(t('shell.tray.active', { count: 1234567 })).toContain(
        expected.number.replace(/[,.]5$/, ''),
      );
    });
  }
});
