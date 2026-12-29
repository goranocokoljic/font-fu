// How the Duplicates module writes the version of a copy and the characters of a
// `GlyphChange`: the cards of a set and Compare copies say both the same way.
import type { DuplicateSetCopy, GlyphChange } from '../api/types';
import { t } from '../i18n';

/** The version; "No readable version" for a string that is none (the API's answer, E65.2). */
export const versionText = (copy: DuplicateSetCopy | undefined): string => {
  if (copy?.versionReadable === false) return t('duplicatesModule.set.noReadableVersion');
  return copy?.version ?? t('duplicatesModule.set.noVersion');
};

/** The first glyphs of a change, each with its name and the character it draws, if any. */
export const glyphItems = (change: GlyphChange | null): { label: string; char: string | null }[] =>
  (change?.first ?? []).map((label, i) => {
    const cp = change?.codePoints?.[i] ?? null;
    return { label, char: cp == null ? null : String.fromCodePoint(cp) };
  });
