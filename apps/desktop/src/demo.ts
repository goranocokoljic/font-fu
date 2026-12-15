// The browser demo of the website (E64.5): the app built with `vite build --mode demo`,
// on the mock API and the demo library (api/mockDemo.ts), from any sub-path (`/demo/`).
//
// What a browser cannot do is hidden or disabled with one short line (`demo.unavailable`).
// Nothing is kept between two visits: settings and view preferences live in memory.
// The address may open the demo on a deep link (`demoLink`): it hides nothing.

/** True in the demo build. */
export const isDemo: boolean = import.meta.env.MODE === 'demo';

/** A `Storage` in memory: what the demo keeps instead of `localStorage`. */
export function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

/**
 * Puts `localStorage` and `sessionStorage` of `win` in memory, before any store reads
 * them: the demo starts the same on every visit and leaves nothing in the browser.
 */
export function keepStorageInMemory(win: Window): void {
  for (const name of ['localStorage', 'sessionStorage'] as const)
    Object.defineProperty(win, name, { value: memoryStorage(), configurable: true });
}

// The demo keeps nothing in the browser: its storage is swapped before any store reads it
// (main.ts imports this module first).
if (isDemo && typeof window !== 'undefined') keepStorageInMemory(window);

/** A view mode the deep link may open. */
export type DemoMode = 'list' | 'grid' | 'table' | 'waterfall';

/** Where a deep link opens the demo: all optional, nothing set is left as it is. */
export interface DemoLink {
  /** The view mode of All fonts. */
  mode?: DemoMode;
  /** "Match by letters" with these letters typed (`?letters=ROag`). */
  letters?: string;
  /** The pangram of this language (`?pangram=sr-Cyrl`). */
  pangram?: string;
}

const MODES: readonly DemoMode[] = ['list', 'grid', 'table', 'waterfall'];

/** The longest letters a link may type: the field's own limit is far above it. */
const LETTERS_MAX = 40;

/**
 * The deep link of an address's query (`location.search`): `mode`, `letters` and
 * `pangram`. A value the demo cannot show is left out; a link with none is empty.
 */
export function demoLink(search: string): DemoLink {
  const q = new URLSearchParams(search);
  const link: DemoLink = {};
  const mode = q.get('mode');
  if (mode && (MODES as readonly string[]).includes(mode)) link.mode = mode as DemoMode;
  const letters = [...(q.get('letters') ?? '').replace(/\s/gu, '')].slice(0, LETTERS_MAX).join('');
  if (letters) link.letters = letters;
  const pangram = q.get('pangram')?.trim();
  if (pangram && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(pangram)) link.pangram = pangram;
  return link;
}
