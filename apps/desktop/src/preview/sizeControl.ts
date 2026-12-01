// The Size control of the family page (E60.4, board 17): a range in px with a step and a
// default. A value from the slider, the field, Ctrl+wheel or a pinch is kept inside the
// range and on a step, so the slider and the field always show the same number.

/** A size the user can change: the range in px, the step and the default. */
export interface SizeBounds {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly default: number;
}

/** The hero's size on the family page. */
export const HERO_SIZE: SizeBounds = { min: 48, max: 240, step: 4, default: 132 };

/** The size of the Styles section's rows on the family page (E60.5). */
export const STYLES_SIZE: SizeBounds = { min: 16, max: 120, step: 2, default: 38 };

/**
 * The three columns of the Text section (E60.6), in their fixed order: captions, body, lead.
 * Each runs 8 to 72 px in steps of 1; only the default differs.
 */
export const TEXT_SIZES: readonly SizeBounds[] = [12, 17, 24].map((d) => ({
  min: 8,
  max: 72,
  step: 1,
  default: d,
}));

/** `value` inside the range and on a step from `min`; not a finite number → the default. */
export function clampSize(value: unknown, bounds: SizeBounds): number {
  const n = typeof value === 'number' ? value : Number.NaN;
  if (!Number.isFinite(n)) return bounds.default;
  const stepped = bounds.min + Math.round((n - bounds.min) / bounds.step) * bounds.step;
  return Math.min(bounds.max, Math.max(bounds.min, stepped));
}

/** One Ctrl+wheel event (a trackpad pinch in Chromium): one step, larger for a pinch out. */
export function wheelSize(size: number, deltaY: number, bounds: SizeBounds): number {
  if (deltaY === 0) return clampSize(size, bounds);
  return clampSize(size + (deltaY < 0 ? bounds.step : -bounds.step), bounds);
}

/** A WebKit pinch that scales the size by `scale` from `start`, on the control's steps. */
export function pinchSize(start: number, scale: number, bounds: SizeBounds): number {
  return clampSize(start * scale, bounds);
}
