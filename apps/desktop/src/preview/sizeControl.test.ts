import { describe, expect, it } from 'vitest';
import { HERO_SIZE, STYLES_SIZE, TEXT_SIZES, clampSize, pinchSize, wheelSize } from './sizeControl';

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

describe('the sizes of the Text columns (E60.6)', () => {
  it('run 8 to 72 px in steps of 1, defaults 12, 17 and 24', () => {
    expect(TEXT_SIZES.map((b) => [b.min, b.max, b.step, b.default])).toEqual([
      [8, 72, 1, 12],
      [8, 72, 1, 17],
      [8, 72, 1, 24],
    ]);
  });

  it('clamp a typed size into the range, on whole pixels', () => {
    const body = TEXT_SIZES[1]!;
    expect(clampSize(7, body)).toBe(8);
    expect(clampSize(73, body)).toBe(72);
    expect(clampSize(200, body)).toBe(72);
    expect(clampSize(20.4, body)).toBe(20);
    expect(clampSize(20.6, body)).toBe(21);
    expect(clampSize(Number.NaN, body)).toBe(17);
  });
});
