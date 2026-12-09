// Where the drag tag stands (E63.2, board 22 "Where it sits"): beside the pointer, never
// under it. Its near edge is 16 px to the side of the pointer's tip (the inline end: right
// in a left-to-right interface, left in a right-to-left one) and its top 12 px below the
// tip. Where it would pass the window's far edge it stands on the other side of the
// pointer; where it would pass the bottom it stands above the pointer. The tip is never
// inside the tag: the tag is always 12 px below or above it.

/** The gap between the pointer's tip and the tag's near side edge, in CSS pixels. */
export const TAG_SIDE_GAP = 16;
/** The gap between the pointer's tip and the tag's top (or bottom, above the pointer). */
export const TAG_DROP_GAP = 12;
/** The tag's widest, in CSS pixels; a longer name is cut with an ellipsis. */
export const TAG_MAX_WIDTH = 260;

export interface TagPlace {
  /** The tag's top-left corner, in window coordinates. */
  x: number;
  y: number;
  /** True when the tag stands on the pointer's inline-start side (it flipped, or RTL). */
  left: boolean;
  /** True when the tag stands above the pointer. */
  above: boolean;
}

/**
 * The top-left corner of a `width` × `height` tag for the pointer at (`px`, `py`) in a
 * `viewWidth` × `viewHeight` window. `rtl` mirrors the sides.
 */
export function tagPlace(
  px: number,
  py: number,
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  rtl = false,
): TagPlace {
  const right = px + TAG_SIDE_GAP;
  const leftX = px - TAG_SIDE_GAP - width;
  const fitsRight = right + width <= viewWidth;
  const fitsLeft = leftX >= 0;
  // The preferred side is the inline end; the other side only when the preferred one
  // passes the window's edge and the other one does not.
  const onLeft = rtl ? fitsLeft || !fitsRight : !fitsRight && fitsLeft;
  const below = py + TAG_DROP_GAP;
  const above = below + height > viewHeight && py - TAG_DROP_GAP - height >= 0;
  return {
    x: onLeft ? leftX : right,
    y: above ? py - TAG_DROP_GAP - height : below,
    left: onLeft,
    above,
  };
}
