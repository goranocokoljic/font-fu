import { describe, expect, it } from 'vitest';

import { coded, renderErrorMessage } from './errorKeys';
import { ERROR_KEYS, type ErrorKey } from './types';

const keys = Object.keys(ERROR_KEYS) as ErrorKey[];

describe('error keys (E59.2)', () => {
  it('fills every sample into its sentence, with no placeholder left', () => {
    for (const key of keys) {
      const info = ERROR_KEYS[key];
      const text = renderErrorMessage(info.message, info.sample);
      expect(text, key).not.toMatch(/[{}]/);
    }
  });

  it('lists exactly the placeholders of each sentence as its values', () => {
    for (const key of keys) {
      const info = ERROR_KEYS[key];
      const placeholders = [
        ...new Set([...info.message.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1])),
      ];
      expect([...info.params], key).toEqual(placeholders);
      expect(Object.keys(info.sample).sort(), key).toEqual([...placeholders].sort());
    }
  });

  it('builds an error with the key, its kind, its values and the English sentence', () => {
    const e = coded('source.notFound', { id: 4 });
    expect(e).toEqual({
      code: 'notFound',
      message: 'Source 4 was not found.',
      detail: null,
      key: 'source.notFound',
      params: { id: '4' },
    });
    expect(coded('collection.unnamed')).toMatchObject({ code: 'invalidRequest', params: {} });
  });

  it('keeps a value it was not given visible', () => {
    expect(renderErrorMessage('{path} is gone {why}.', { path: 'D:\\Fonts' })).toBe(
      'D:\\Fonts is gone {why}.',
    );
  });
});
