// The Text section of the family page (E42.4): which passage it reads and how each size sets it.
import type { Axis, AxisValue } from '../api/types';
import { PARAGRAPH } from './sampleText';
import { variationSettings } from './variations';

/**
 * The roles of the three columns, in their fixed order; each names a label in
 * `family.textRoles`. The sizes are the user's (`TEXT_SIZES`, the family sizes store).
 */
export const READING_ROLES = ['captions', 'body', 'lead'] as const;
/** The column whose size the ink block shows: the body. */
export const INK_COLUMN = 1;

/** Line length in `ch` at the first column's size. At the default, three columns fit a 1,000 px window. */
export const MEASURE = { min: 40, max: 90, step: 1, default: 45 } as const;
/** Line height, unitless. */
export const LEADING = { min: 1.1, max: 1.8, step: 0.05, default: 1.45 } as const;

/** What the section reads when the user's preview text is too short to read as a passage. */
export const STOCK_PASSAGE = `${PARAGRAPH} The best type does not call attention to itself.`;
/** Preview text of this many characters or fewer is too short to read as a passage. */
const TOO_SHORT = 80;

/** The user's preview text when it is longer than 80 characters, otherwise the stock passage. */
export function readingPassage(text: string): string {
  const own = text.trim();
  return [...own].length > TOO_SHORT ? own : STOCK_PASSAGE;
}

/**
 * The CSS `font-variation-settings` of the passage at `px`: the axes as the hero has them, with
 * `opsz` at that size, or at the end of the axis when the size is outside it. `normal` for a
 * static face.
 */
export function readingVariation(axes: Axis[], moved: readonly AxisValue[], px: number): string {
  const opsz = axes.find((a) => a.tag === 'opsz');
  if (!opsz) return variationSettings(axes, [...moved]);
  const low = opsz.min ?? px;
  const high = opsz.max ?? px;
  const value = Math.min(high, Math.max(low, px));
  return variationSettings(axes, [{ tag: 'opsz', value }, ...moved]);
}

/**
 * Whether the three columns stack, one under the other (E60.6). They stack when the sizes make
 * them too wide: even at the default measure, three columns of the first column's size and the
 * gaps between them are wider than the row. A longer measure alone still scrolls the row.
 * `columnPx` is the width of a column at `measure`; all widths are in px.
 */
export function stacksColumns(
  columnPx: number,
  measure: number,
  rowPx: number,
  gapPx: number,
): boolean {
  if (!(columnPx > 0 && measure > 0 && rowPx > 0)) return false;
  const atDefault = (columnPx * MEASURE.default) / measure;
  return 3 * atDefault + 2 * gapPx > rowPx + 0.5;
}
