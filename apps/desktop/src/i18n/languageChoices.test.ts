import { afterEach, describe, expect, it } from 'vitest';
import {
  CATALOGS,
  isTranslated,
  languageChoices,
  LOCALES,
  localeName,
  PSEUDO_RTL,
  setLocale,
  t,
  TRANSLATIONS_URL,
} from '.';

// E59.12: the Language setting's order, and the line that asks for help with a translation.

afterEach(() => setLocale('en'));

describe('languageChoices', () => {
  it('lists English first, then the others by their own names from A to Z', () => {
    expect(languageChoices()).toEqual([
      'en',
      'de', // Deutsch
      'es', // Español
      'fr', // Français
      'hr', // Hrvatski
      'it', // Italiano
      'pt-br', // Português (Brasil)
      'pt-pt', // Português (Portugal)
      'sr-latn', // Srpski (latinica)
    ]);
  });

  it('offers every catalog once, whatever order CATALOGS has', () => {
    const choices = languageChoices();
    expect([...choices].sort()).toEqual([...LOCALES].sort());
    const names = choices.slice(1).map(localeName);
    expect(names).toEqual(
      [...names].sort((a, b) => a.localeCompare(b, 'und', { sensitivity: 'base' })),
    );
  });

  it('names each catalog by its own name, the tag when it has none', () => {
    expect(localeName('de')).toBe('Deutsch');
    expect(localeName('xx')).toBe('xx');
  });
});

describe('the translation help line', () => {
  it('shows for every catalog but English, and not for the pseudo-locale', () => {
    setLocale('en');
    expect(isTranslated()).toBe(false);
    setLocale(PSEUDO_RTL);
    expect(isTranslated()).toBe(false);
    for (const tag of LOCALES.filter((l) => l !== 'en')) {
      setLocale(tag);
      expect(isTranslated(), tag).toBe(true);
    }
  });

  it('is said in every catalog, in its own words', () => {
    for (const tag of Object.keys(CATALOGS)) {
      setLocale(tag);
      const mistake = t('language.mistake');
      const improve = t('language.improve');
      if (tag === 'en') continue;
      setLocale('en');
      expect(mistake, tag).not.toBe(t('language.mistake'));
      expect(improve, tag).not.toBe(t('language.improve'));
    }
  });

  it("opens the catalogs' folder of the repository, over https", () => {
    expect(TRANSLATIONS_URL).toMatch(
      /^https:\/\/github\.com\/[^/]+\/font-manager\/tree\/main\/apps\/desktop\/src\/locales$/,
    );
  });
});
