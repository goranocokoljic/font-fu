import { afterEach, describe, expect, it } from 'vitest';
import { createMockClient } from './mock';
import { withFailNext, type MockFailure } from './mockFail';

type Host = { __fmMockFailNext?: MockFailure[] };

afterEach(() => delete (globalThis as Host).__fmMockFailNext);

describe('withFailNext (E59.4)', () => {
  it('fails the next call of the named method once, with the coded error', async () => {
    const client = withFailNext(createMockClient());
    (globalThis as Host).__fmMockFailNext = [
      { method: 'listSources', key: 'folder.notFound', params: { path: '/Volumes/Gone' } },
    ];
    await expect(client.listSources()).rejects.toMatchObject({
      code: 'notFound',
      key: 'folder.notFound',
      params: { path: '/Volumes/Gone' },
      message: 'The folder /Volumes/Gone was not found.',
    });
    await expect(client.listSources()).resolves.toBeInstanceOf(Array);
    expect((globalThis as Host).__fmMockFailNext).toEqual([]);
  });

  it('leaves every call alone when nothing is queued', async () => {
    const client = withFailNext(createMockClient());
    await expect(client.listSources()).resolves.toBeInstanceOf(Array);
  });
});
