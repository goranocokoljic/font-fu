import { describe, expect, it } from 'vitest';
import { HERO_SIZE, STYLES_SIZE, clampSize, pinchSize, wheelSize } from './sizeControl';

describe('the Size control of the family page', () => {
  it('runs the hero from 48 to 240 px with 132 as the default', () => {
    expect(HERO_SIZE).toMatchObject({ min: 48, max: 240, default: 132 });
    // The default and both ends lie on a step, so the slider can show them.
    for (const v of [HERO_SIZE.min, HERO_SIZE.default, HERO_SIZE.max]) {
      expect(clampSize(v, HERO_SIZE)).toBe(v);
    }
  });

  it('keeps a size inside the range and on a step', () => {
    expect(clampSize(20, HERO_SIZE)).toBe(48);
    expect(clampSize(999, HERO_SIZE)).toBe(240);
    expect(clampSize(131, HERO_SIZE)).toBe(132);
    expect(clampSize(129, HERO_SIZE)).toBe(128);
  });

  it('takes the default for a value that is not a number', () => {
    expect(clampSize(Number.NaN, HERO_SIZE)).toBe(132);
    expect(clampSize('96', HERO_SIZE)).toBe(132);
    expect(clampSize(undefined, HERO_SIZE)).toBe(132);
  });

  it('moves one step per Ctrl+wheel event, larger for a pinch out', () => {
    expect(wheelSize(132, -3, HERO_SIZE)).toBe(136);
    expect(wheelSize(132, 120, HERO_SIZE)).toBe(128);
    expect(wheelSize(132, 0, HERO_SIZE)).toBe(132);
    expect(wheelSize(240, -1, HERO_SIZE)).toBe(240);
    expect(wheelSize(48, 1, HERO_SIZE)).toBe(48);
  });

  it('scales a WebKit pinch from where it started, on the steps', () => {
    expect(pinchSize(100, 1.5, HERO_SIZE)).toBe(152);
    expect(pinchSize(132, 0.1, HERO_SIZE)).toBe(48);
    expect(pinchSize(132, 10, HERO_SIZE)).toBe(240);
  });

  it('runs the Styles rows from 16 to 120 px with 38 as the default (E60.5)', () => {
    expect(STYLES_SIZE).toMatchObject({ min: 16, max: 120, default: 38 });
    for (const v of [STYLES_SIZE.min, STYLES_SIZE.default, STYLES_SIZE.max]) {
      expect(clampSize(v, STYLES_SIZE)).toBe(v);
    }
    expect(clampSize(Number.NaN, STYLES_SIZE)).toBe(38);
  });
});
