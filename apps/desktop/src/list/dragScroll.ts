// How fast the sidebar scrolls by itself during a drag (E63.4, board 22 "At the sidebar"):
// while the pointer is within 32 px of the top or the bottom of its scrolling area, faster the
// nearer the edge, 600 px a second at most.

/** How far from the top or bottom edge the pointer scrolls, in CSS pixels. */
export const SCROLL_ZONE = 32;
/** The speed at the edge itself, in CSS pixels a second. */
export const SCROLL_MAX = 600;

/**
 * The speed for a pointer at `y` over an area from `top` to `bottom`, in pixels a second:
 * below 0 scrolls up, above 0 down; 0 outside the zones and outside the area. In an area too
 * low for two zones the nearer edge wins.
 */
export function edgeScrollSpeed(y: number, top: number, bottom: number): number {
  if (y < top || y > bottom) return 0;
  const up = y - top <= bottom - y;
  const distance = up ? y - top : bottom - y;
  if (distance >= SCROLL_ZONE) return 0;
  const speed = SCROLL_MAX * (1 - distance / SCROLL_ZONE);
  return up ? -speed : speed;
}
