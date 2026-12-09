import { describe, expect, it } from 'vitest';
import { TAG_DROP_GAP, TAG_SIDEBAR_GAP, TAG_SIDE_GAP, tagPlace } from './dragTag';

const W = 1000;
const H = 700;
const TAG = { w: 180, h: 32 };

/** True when the point is inside the box (edges included). */
function inside(px: number, py: number, x: number, y: number, w: number, h: number): boolean {
  return px >= x && px <= x + w && py >= y && py <= y + h;
}

describe('tagPlace', () => {
  it('stands 16 px to the right of the tip and 12 px below it', () => {
    expect(tagPlace(400, 300, TAG.w, TAG.h, W, H)).toEqual({
      x: 400 + TAG_SIDE_GAP,
      y: 300 + TAG_DROP_GAP,
      left: false,
      above: false,
    });
  });

  it('near the right edge it stands on the left of the pointer', () => {
    const p = tagPlace(900, 300, TAG.w, TAG.h, W, H);
    expect(p).toMatchObject({ x: 900 - TAG_SIDE_GAP - TAG.w, y: 312, left: true });
    // Exactly fitting still stands on the right.
    expect(tagPlace(W - TAG.w - TAG_SIDE_GAP, 300, TAG.w, TAG.h, W, H).left).toBe(false);
    expect(tagPlace(W - TAG.w - TAG_SIDE_GAP + 1, 300, TAG.w, TAG.h, W, H).left).toBe(true);
  });

  it('near the bottom edge it stands above the pointer', () => {
    const p = tagPlace(400, 690, TAG.w, TAG.h, W, H);
    expect(p).toMatchObject({ x: 416, y: 690 - TAG_DROP_GAP - TAG.h, above: true });
    expect(tagPlace(400, H - TAG.h - TAG_DROP_GAP, TAG.w, TAG.h, W, H).above).toBe(false);
    expect(tagPlace(400, H - TAG.h - TAG_DROP_GAP + 1, TAG.w, TAG.h, W, H).above).toBe(true);
  });

  it('in the bottom-right corner it stands above and to the left', () => {
    expect(tagPlace(990, 695, TAG.w, TAG.h, W, H)).toEqual({
      x: 990 - 16 - TAG.w,
      y: 695 - 12 - TAG.h,
      left: true,
      above: true,
    });
  });

  it('at the left and top edges it keeps its usual side', () => {
    expect(tagPlace(0, 0, TAG.w, TAG.h, W, H)).toEqual({ x: 16, y: 12, left: false, above: false });
  });

  it('right to left: the sides are mirrored', () => {
    expect(tagPlace(400, 300, TAG.w, TAG.h, W, H, true)).toMatchObject({
      x: 400 - TAG_SIDE_GAP - TAG.w,
      y: 312,
      left: true,
    });
    // Near the left edge (the far edge in RTL) it stands on the right of the pointer.
    expect(tagPlace(100, 300, TAG.w, TAG.h, W, H, true)).toMatchObject({ x: 116, left: false });
    // Near the right edge (the near edge in RTL) it keeps the left.
    expect(tagPlace(990, 300, TAG.w, TAG.h, W, H, true).left).toBe(true);
    expect(tagPlace(100, 695, TAG.w, TAG.h, W, H, true)).toMatchObject({ x: 116, above: true });
  });

  it('a window too narrow for either side keeps the preferred side', () => {
    expect(tagPlace(100, 300, TAG.w, TAG.h, 250, H).left).toBe(false);
    expect(tagPlace(100, 300, TAG.w, TAG.h, 250, H, true).left).toBe(true);
  });

  it('the tip is never inside the tag, anywhere in the window', () => {
    for (const rtl of [false, true])
      for (let px = 0; px <= W; px += 25)
        for (let py = 0; py <= H; py += 25) {
          const p = tagPlace(px, py, 260, TAG.h, W, H, rtl);
          expect(inside(px, py, p.x, p.y, 260, TAG.h), `${px},${py} rtl=${rtl}`).toBe(false);
        }
  });
});

describe('tagPlace in the main window (E63.3)', () => {
  const at = (x: number, y: number, rtl = false, sidebar = 232) =>
    tagPlace(x, y, TAG.w, TAG.h, W, H, rtl, { sidebar });

  it('over the sidebar it waits 10 px outside its edge, its middle level with the pointer', () => {
    expect(at(100, 300)).toEqual({ x: 232 + TAG_SIDEBAR_GAP, y: 284, left: false, above: false });
    expect(at(232, 300).x).toBe(242);
    expect(at(100, 300, false, 400).x).toBe(410);
    // It stays in the window at the top and the bottom.
    expect(at(100, 2).y).toBe(0);
    expect(at(100, H - 2).y).toBe(H - TAG.h);
  });

  it('a hidden sidebar changes nothing', () => {
    expect(at(100, 300, false, 0)).toEqual(tagPlace(100, 300, TAG.w, TAG.h, W, H));
  });

  it('right to left: the sidebar is on the right, the tag on its left', () => {
    expect(at(900, 300, true)).toEqual({
      x: W - 232 - TAG_SIDEBAR_GAP - TAG.w,
      y: 284,
      left: true,
      above: false,
    });
    expect(at(W - 232, 300, true).y).toBe(284);
    // The left of the window is not the sidebar there.
    expect(at(100, 300, true)).toMatchObject({ x: 116, y: 312 });
  });

  it('never enters the sidebar, wherever the pointer is', () => {
    for (const rtl of [false, true])
      for (let px = 0; px <= W; px += 10)
        for (let py = 0; py <= H; py += 50) {
          // 460 px: the widest tag with its action part; a 400 px sidebar is the widest.
          const p = tagPlace(px, py, 460, TAG.h, W, H, rtl, { sidebar: 400 });
          if (rtl) expect(p.x + 460, `${px},${py}`).toBeLessThanOrEqual(W - 400 - TAG_SIDEBAR_GAP);
          else expect(p.x, `${px},${py}`).toBeGreaterThanOrEqual(400 + TAG_SIDEBAR_GAP);
          expect(inside(px, py, p.x, p.y, 460, TAG.h), `${px},${py}`).toBe(false);
        }
  });

  it('over the selection bar it stays above the bar', () => {
    const bar = { left: 300, top: 600, right: 800, bottom: 650 };
    for (const y of [600, 620, 650])
      expect(tagPlace(400, y, TAG.w, TAG.h, W, H, false, { bar })).toMatchObject({
        x: 416,
        y: 600 - TAG_DROP_GAP - TAG.h,
        above: true,
      });
    // Beside the bar and over it: the usual place.
    expect(tagPlace(290, 620, TAG.w, TAG.h, W, H, false, { bar }).y).toBe(632);
    expect(tagPlace(400, 590, TAG.w, TAG.h, W, H, false, { bar }).y).toBe(602);
  });
});
