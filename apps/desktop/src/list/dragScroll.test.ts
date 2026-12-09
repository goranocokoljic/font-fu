import { describe, expect, it } from 'vitest';
import { edgeScrollSpeed, SCROLL_MAX, SCROLL_ZONE } from './dragScroll';

describe('edgeScrollSpeed (E63.4)', () => {
  const at = (y: number) => edgeScrollSpeed(y, 100, 900);

  it('is 600 px a second at an edge, less the farther from it, and 0 from 32 px on', () => {
    expect([SCROLL_ZONE, SCROLL_MAX]).toEqual([32, 600]);
    expect(at(100)).toBe(-600);
    expect(at(108)).toBe(-450);
    expect(at(116)).toBe(-300);
    expect(at(131)).toBeCloseTo(-18.75);
    expect(at(132)).toBe(0);
    expect(at(500)).toBe(0);
    expect(at(868)).toBe(0);
    expect(at(869)).toBeCloseTo(18.75);
    expect(at(884)).toBe(300);
    expect(at(900)).toBe(600);
  });

  it('is 0 outside the area', () => {
    expect(at(99)).toBe(0);
    expect(at(901)).toBe(0);
  });

  it('follows the nearer edge where the area is too low for two zones', () => {
    expect(edgeScrollSpeed(10, 0, 40)).toBeLessThan(0);
    expect(edgeScrollSpeed(30, 0, 40)).toBeGreaterThan(0);
  });
});
