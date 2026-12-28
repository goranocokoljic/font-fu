import { clearMocks, mockConvertFileSrc, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { watch } from 'vue';
import { setClient, tauriClient } from '../api/client';
import {
  FaceLoader,
  catalogFamily,
  faceFamily,
  setFaceLoader,
  useFaceLoader,
  type FontFaceSetLike,
} from './faceLoader';

/** A stand-in for `FontFace`: records its family and source. */
class FakeFace {
  constructor(
    readonly family: string,
    readonly source: string,
    private readonly fail = false,
  ) {}
  load(): Promise<unknown> {
    return this.fail ? Promise.reject(new Error('bad font')) : Promise.resolve(this);
  }
}

/** A stand-in for `document.fonts`. */
class FakeSet implements FontFaceSetLike<FakeFace> {
  readonly faces = new Set<FakeFace>();
  added = 0;
  add(f: FakeFace) {
    this.added += 1;
    this.faces.add(f);
  }
  delete(f: FakeFace) {
    return this.faces.delete(f);
  }
  families() {
    return [...this.faces].map((f) => f.family).sort();
  }
}

function setup(maxIdle = 3, failing: number[] = []) {
  const fonts = new FakeSet();
  const loader = new FaceLoader<FakeFace>({
    fonts,
    create: (family, source) =>
      new FakeFace(
        family,
        source,
        failing.some((id) => family === faceFamily(id)),
      ),
    url: (face) => `fmfont://localhost/${face}`,
    maxIdle,
  });
  return { fonts, loader };
}

describe('FaceLoader', () => {
  it('says where the load of a face stands, and follows it (E65.7)', async () => {
    const { loader } = setup(0, [2]);
    const seen: unknown[] = [];
    const stop = watch(
      () => [loader.stateOf(1), loader.stateOf(2)],
      (now) => seen.push(now),
      {
        immediate: true,
        flush: 'sync',
      },
    );
    await Promise.allSettled([loader.acquire(1), loader.acquire(2)]);
    expect(seen[0]).toEqual([null, null]);
    expect(seen).toContainEqual(['loading', 'loading']);
    expect(seen.at(-1)).toEqual(['loaded', 'failed']);
    // An unloaded face is asked again, so it has no state any more.
    loader.release(1);
    loader.release(2);
    expect(seen.at(-1)).toEqual([null, null]);
    stop();
  });

  it('tells of a failed load once per face, and of a loaded one never', async () => {
    const told: [number, string][] = [];
    const loader = new FaceLoader<FakeFace>({
      fonts: new FakeSet(),
      create: (family, source) => new FakeFace(family, source, family !== faceFamily(1)),
      url: (face) => `/${face}`,
      maxIdle: 0,
      failed: (face, error) => told.push([face, String(error)]),
    });
    for (const face of [1, 2, 2, 3]) {
      await loader.acquire(face).catch(() => undefined);
      // Unloaded at once, so the next one registers the file again.
      loader.release(face);
    }
    expect(told).toEqual([
      [2, 'Error: bad font'],
      [3, 'Error: bad font'],
    ]);
  });

  it('registers a face once, from its URL, under its own family name', async () => {
    const { fonts, loader } = setup();
    await expect(loader.acquire(12)).resolves.toBe('fm-face-12');
    await loader.acquire(12);
    expect(fonts.added).toBe(1);
    const [face] = fonts.faces;
    expect(face!.family).toBe('fm-face-12');
    expect(face!.source).toBe('url("fmfont://localhost/12")');
  });

  it('keeps a face while any row still uses it', () => {
    const { fonts, loader } = setup(0);
    void loader.acquire(1);
    void loader.acquire(1);
    loader.release(1);
    expect(fonts.families()).toEqual(['fm-face-1']);
    loader.release(1);
    expect(fonts.families()).toEqual([]);
  });

  it('unloads the oldest released faces beyond the idle limit', () => {
    const { fonts, loader } = setup(2);
    for (const id of [1, 2, 3, 4]) void loader.acquire(id);
    for (const id of [1, 2, 3]) loader.release(id);
    expect(fonts.families()).toEqual(['fm-face-2', 'fm-face-3', 'fm-face-4']);
    expect(loader.loaded).toBe(3);
    expect(loader.inUse).toBe(1);
  });

  it('reuses an idle face without loading it again', () => {
    const { fonts, loader } = setup(2);
    void loader.acquire(1);
    loader.release(1);
    void loader.acquire(1);
    expect(fonts.added).toBe(1);
    for (const id of [2, 3, 4]) {
      void loader.acquire(id);
      loader.release(id);
    }
    // Face 1 is in use again, so it is not unloaded with the idle ones.
    expect(fonts.families()).toContain('fm-face-1');
  });

  it('does not leak faces over 1,000 rows scrolled past', () => {
    const { fonts, loader } = setup(48);
    const visible = 12;
    for (let top = 0; top < 1000; top++) {
      void loader.acquire(top + visible);
      if (top === 0) for (let id = 0; id < visible; id++) void loader.acquire(id);
      loader.release(top);
      expect(fonts.faces.size).toBeLessThanOrEqual(visible + 1 + 48);
    }
    expect(fonts.added).toBe(1000 + visible);
    expect(loader.inUse).toBe(visible);
    expect(fonts.faces.size).toBe(visible + 48);
    loader.trim();
    expect(fonts.faces.size).toBe(visible);
  });

  it('reports a face that cannot load and still unloads it', async () => {
    const { fonts, loader } = setup(0, [5]);
    await expect(loader.acquire(5)).rejects.toThrow('bad font');
    loader.release(5);
    expect(fonts.faces.size).toBe(0);
  });

  it('ignores a release without an acquire', () => {
    const { fonts, loader } = setup(0);
    loader.release(9);
    void loader.acquire(9);
    loader.release(9);
    loader.release(9);
    expect(loader.loaded).toBe(0);
    expect(fonts.faces.size).toBe(0);
  });

  it('registers a catalog preview by its own name and URL, apart from the faces', async () => {
    const { fonts, loader } = setup(1);
    const name = catalogFamily('googleFonts', 'Space Mono');
    expect(name).toBe('fm-catalog-googleFonts-5370616365204d6f6e6f');
    const url = () => '/fmfont/catalog-googleFonts-5370616365204d6f6e6f';
    await expect(loader.acquireSource(name, url)).resolves.toBe(name);
    await loader.acquireSource(name, url);
    await loader.acquire(1);
    expect(fonts.added).toBe(2);
    expect([...fonts.faces].find((f) => f.family === name)?.source).toBe(`url("${url()}")`);
    loader.releaseSource(name);
    expect(loader.inUse).toBe(2);
    loader.releaseSource(name);
    loader.release(1);
    // One idle face is kept: the preview, released first, is unloaded.
    expect(fonts.families()).toEqual([faceFamily(1)]);
  });
});

// The app's own loader, over the webview's `FontFace` and the Tauri client (E65.5).
describe('useFaceLoader', () => {
  afterEach(() => {
    setFaceLoader(undefined);
    setClient(undefined);
    clearMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, 'fonts');
  });

  it('sends the webview’s error for a face that did not load to the app’s log command', async () => {
    const sent: [string, unknown][] = [];
    mockIPC((cmd, args) => {
      sent.push([cmd, args]);
    });
    mockConvertFileSrc('windows');
    setClient(tauriClient);
    vi.stubGlobal(
      'FontFace',
      class {
        constructor(private readonly family: string) {}
        load(): Promise<unknown> {
          return this.family === faceFamily(7)
            ? Promise.reject(new DOMException('A network error occurred.', 'NetworkError'))
            : Promise.resolve(this);
        }
      },
    );
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { add: () => undefined, delete: () => true },
    });
    setFaceLoader(undefined);

    await useFaceLoader().acquire(6);
    await expect(useFaceLoader().acquire(7)).rejects.toThrow();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent).toEqual([
      [
        'report_font_load_failure',
        { face: 7, reported: 'NetworkError: A network error occurred.' },
      ],
    ]);
  });
});
