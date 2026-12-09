// Where the drag tag stands (E63.2, board 22 "Where it sits"): beside the pointer, never
// under it. Its near edge is 16 px to the side of the pointer's tip (the inline end: right
// in a left-to-right interface, left in a right-to-left one) and its top 12 px below the
// tip. Where it would pass the window's far edge it stands on the other side of the
// pointer; where it would pass the bottom it stands above the pointer. The tip is never
// inside the tag: the tag is always 12 px below or above it.
//
// It never enters the sidebar (E63.3, board 22 "At the sidebar"): while the pointer is over
// the sidebar the tag waits 10 px outside the sidebar's edge, level with the pointer. Over the
// selection bar it stays above the bar.

/** The gap between the pointer's tip and the tag's near side edge, in CSS pixels. */
export const TAG_SIDE_GAP = 16;
/** The gap between the pointer's tip and the tag's top (or bottom, above the pointer). */
export const TAG_DROP_GAP = 12;

/** The gap between the sidebar's edge and the tag while the pointer is over the sidebar. */
export const TAG_SIDEBAR_GAP = 10;

/** What of the main window the tag keeps clear of. */
export interface TagShell {
  /** The sidebar's width at the window's inline start; 0 while it is hidden. */
  sidebar?: number;
  /** The selection bar's box, in window coordinates. */
  bar?: { left: number; top: number; right: number; bottom: number } | null;
}

export interface TagPlace {
  /** The tag's top-left corner, in window coordinates. */
  x: number;
  y: number;
  /** True when the tag stands left of the pointer (it changed side, or the interface is RTL). */
  left: boolean;
  /** True when the tag stands above the pointer. */
  above: boolean;
}

/**
 * The top-left corner of a `width` × `height` tag for the pointer at (`px`, `py`) in a
 * `viewWidth` × `viewHeight` window. `rtl` mirrors the sides; `shell` is what the tag keeps clear of.
 */
export function tagPlace(
  px: number,
  py: number,
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  rtl = false,
  { sidebar = 0, bar = null }: TagShell = {},
): TagPlace {
  // The x nearest to the sidebar the tag may have: its far side in RTL, its near side else.
  const edge = rtl ? viewWidth - sidebar - TAG_SIDEBAR_GAP - width : sidebar + TAG_SIDEBAR_GAP;
  if (sidebar > 0 && (rtl ? px >= viewWidth - sidebar : px <= sidebar)) {
    const y = Math.max(0, Math.min(py - height / 2, viewHeight - height));
    return { x: edge, y, left: rtl, above: false };
  }
  const right = px + TAG_SIDE_GAP;
  const leftX = px - TAG_SIDE_GAP - width;
  const fitsRight = right + width <= viewWidth;
  const fitsLeft = leftX >= 0;
  // The preferred side is the inline end; the other side only when the preferred one
  // passes the window's edge and the other one does not.
  const onLeft = rtl ? fitsLeft || !fitsRight : !fitsRight && fitsLeft;
  const below = py + TAG_DROP_GAP;
  const overBar =
    bar !== null && px >= bar.left && px <= bar.right && py >= bar.top && py <= bar.bottom;
  const tip = overBar ? bar.top : py;
  const above = overBar || (below + height > viewHeight && py - TAG_DROP_GAP - height >= 0);
  const x = onLeft ? leftX : right;
  // Beside the pointer, but out of the sidebar: the tag is above or below the tip, so it may
  // move over it sideways.
  const clear = sidebar > 0 ? (rtl ? Math.min(x, edge) : Math.max(x, edge)) : x;
  return {
    x: clear,
    y: above ? tip - TAG_DROP_GAP - height : below,
    left: onLeft,
    above,
  };
}
