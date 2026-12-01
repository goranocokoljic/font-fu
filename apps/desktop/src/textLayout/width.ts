// The Layout pane's page width (E60.8): what a drag on a page edge, an arrow key on it or a
// typed number makes of the width. The range and the steps are the core's (`layoutBounds`'s
// `widthPx`, the same `WIDTH_PX` `clampLayout` uses), so the page never shows a width the core
// would not keep; the committed width still goes through `setLayoutWidthLock`.
import type { BlockRange } from '../api/types';
import { fit } from './gesture';

/** Which edge of the page a handle is: the start edge moves the opposite way. */
export type PageEdge = 'start' | 'end';

/** `px` inside the core's width range, in whole pixels; null without a range or a number. */
export function clampWidth(px: number, range: BlockRange | null | undefined): number | null {
  if (!range || !Number.isFinite(px)) return null;
  return Math.round(fit(px, range));
}

/** Outward on `edge` for a move of `dx` px to the right (on the start edge that is inward). */
const outward = (dx: number, edge: PageEdge, rtl: boolean) => ((edge === 'end') !== rtl ? dx : -dx);

/**
 * The width after a drag of `dx` px on `edge` from `start`. The page stays centred, so the
 * width changes by `perPx` (two: both edges move) per pixel; outward widens it.
 */
export function dragWidth(
  start: number,
  dx: number,
  edge: PageEdge,
  range: BlockRange | null | undefined,
  rtl = false,
): number | null {
  return clampWidth(start + outward(dx, edge, rtl) * (range?.perPx ?? 0), range);
}

/**
 * The width after an arrow key on a handle: the key moves the edge, so Right widens on the end
 * edge and narrows on the start edge; one step of width (ten with Shift). Null for any other key.
 */
export function keyWidth(
  current: number,
  key: string,
  shift: boolean,
  edge: PageEdge,
  range: BlockRange | null | undefined,
  rtl = false,
): number | null {
  const dir = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  if (!dir) return null;
  const steps = outward(dir, edge, rtl) * (shift ? 10 : 1);
  return clampWidth(current + steps * (range?.step ?? 0), range);
}
