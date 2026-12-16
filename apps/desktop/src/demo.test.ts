import { describe, expect, it } from 'vitest';
import { demoLink, isDemo, keepStorageInMemory, memoryStorage } from './demo';

describe('the browser demo (E64.5)', () => {
  it('is off outside the demo build', () => {
    expect(isDemo).toBe(false);
  });

  it('reads a deep link from the address: mode, letters, pangram', () => {
    expect(demoLink('?mode=grid&letters=ROag')).toEqual({ mode: 'grid', letters: 'ROag' });
    expect(demoLink('?pangram=sr-Cyrl')).toEqual({ pangram: 'sr-Cyrl' });
    expect(demoLink('?letters=R%20O%20a%20g')).toEqual({ letters: 'ROag' });
    expect(demoLink('')).toEqual({});
  });

  it('leaves out what the demo cannot show', () => {
    expect(demoLink('?mode=settings&pangram=%3Cscript%3E&letters=%20')).toEqual({});
    expect(demoLink(`?letters=${'Љ'.repeat(100)}`).letters).toHaveLength(40);
  });

  it('keeps storage in memory: nothing reaches the browser’s own', () => {
    const own = window.localStorage;
    own.clear();
    const win = Object.create(window) as Window;
    keepStorageInMemory(win);
    win.localStorage.setItem('fm.views.v1', '{}');
    expect(win.localStorage.getItem('fm.views.v1')).toBe('{}');
    expect(win.localStorage.length).toBe(1);
    expect(own.length).toBe(0);
    expect(win.sessionStorage).not.toBe(window.sessionStorage);
  });

  it('a memory storage behaves as Storage', () => {
    const s = memoryStorage();
    s.setItem('a', '1');
    s.setItem('b', '2');
    expect(s.key(1)).toBe('b');
    s.removeItem('a');
    expect(s.getItem('a')).toBeNull();
    s.clear();
    expect(s.length).toBe(0);
  });
});
