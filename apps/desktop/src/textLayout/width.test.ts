import { describe, expect, it } from 'vitest';
import { MOCK_LAYOUT_BOUNDS } from '../api/mock';
import { clampWidth, dragWidth, keyWidth } from './width';

const range = MOCK_LAYOUT_BOUNDS.widthPx!;

describe('the page width (E60.8)', () => {
  it('keeps a width inside the core range, in whole pixels', () => {
    expect(clampWidth(620.4, range)).toBe(620);
    expect(clampWidth(20, range)).toBe(range.min);
    expect(clampWidth(99_999, range)).toBe(range.max);
    expect(clampWidth(Number.NaN, range)).toBeNull();
    // Without the core's range there is no number of the component's own.
    expect(clampWidth(620, null)).toBeNull();
  });

  it('a drag on an edge moves both edges: the page stays centred', () => {
    // perPx is 2: 10 px outward on one edge is 20 px of width.
    expect(dragWidth(600, 10, 'end', range)).toBe(620);
    expect(dragWidth(600, -10, 'start', range)).toBe(620);
    expect(dragWidth(600, 10, 'start', range)).toBe(580);
    expect(dragWidth(600, -10, 'end', range)).toBe(580);
    // Right to left: the start edge is on the right.
    expect(dragWidth(600, 10, 'start', range, true)).toBe(620);
    expect(dragWidth(600, -1000, 'end', range)).toBe(range.min);
  });

  it('an arrow key moves the edge it is on, Shift ten steps', () => {
    expect(keyWidth(600, 'ArrowRight', false, 'end', range)).toBe(610);
    expect(keyWidth(600, 'ArrowLeft', false, 'end', range)).toBe(590);
    expect(keyWidth(600, 'ArrowLeft', false, 'start', range)).toBe(610);
    expect(keyWidth(600, 'ArrowRight', true, 'end', range)).toBe(700);
    expect(keyWidth(170, 'ArrowLeft', true, 'end', range)).toBe(range.min);
    expect(keyWidth(600, 'ArrowUp', false, 'end', range)).toBeNull();
  });
});
