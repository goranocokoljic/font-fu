import { describe, expect, it } from 'vitest';
import { createMockClient, demoOptions, mockDemo } from './mock';
import { DEMO_FAMILIES, DEMO_FAMILY_BASE, demoFonts } from './mockDemo';
import { WALL_FAMILY_BASE } from './mockWall';

// The demo library of the browser demo (E64.5). That every claim is true of its file
// (letters, axes) and every licence is OFL, Apache or UFL, the demo build itself checks
// (scripts/demo/demo-fonts.mjs, tested in scripts/demo/demo.test.mjs).

const client = () => createMockClient(demoOptions());

async function namesFor(code?: string): Promise<string[]> {
  const res = await client().search({
    query: '',
    filters: code ? { supports: { kind: 'languages', codes: [code] } } : {},
    page: { offset: 0, limit: 1000 },
  });
  return res.families.map((h) => h.family.name);
}

describe('the demo library (E64.5)', () => {
  it('serves 30 to 40 families, and only them: not the sample or the wall', async () => {
    const names = await namesFor();
    expect(names.length).toBeGreaterThanOrEqual(30);
    expect(names.length).toBeLessThanOrEqual(40);
    expect(new Set(names)).toEqual(new Set(DEMO_FAMILIES.map((f) => f.name)));
    expect(names).not.toContain('Inter');
    expect(DEMO_FAMILY_BASE).toBeGreaterThanOrEqual(WALL_FAMILY_BASE + 100);
  });

  it('gives every face a TTF or OTF file of its own from fixtures/fonts', () => {
    const fonts = demoFonts();
    expect(new Set(fonts.map((f) => f.id)).size).toBe(fonts.length);
    expect(new Set(fonts.map((f) => f.file)).size).toBe(fonts.length);
    for (const f of fonts)
      expect(f.file).toMatch(/^(google-repo|google-static|fontshare)\/.+\.(ttf|otf)$/);
    expect(fonts.length).toBe(mockDemo().faces.length);
  });

  it('covers Latin, Cyrillic and Greek, so the language filter shows something true', async () => {
    const serbian = await namesFor('sr-Cyrl');
    expect(serbian.sort()).toEqual(
      [
        'Comfortaa',
        'JetBrains Mono',
        'Libre Franklin',
        'Mulish',
        'Nobile',
        'Nunito',
        'Press Start 2P',
        'Roboto Slab',
        'Tuffy',
        'Ubuntu',
        'Ubuntu Mono',
      ].sort(),
    );
    const greek = await namesFor('el');
    expect(greek.sort()).toEqual(
      [
        'Comfortaa',
        'JetBrains Mono',
        'Press Start 2P',
        'Roboto Slab',
        'Tuffy',
        'Ubuntu',
        'Ubuntu Mono',
      ].sort(),
    );
    const polish = await namesFor('pl');
    expect(polish).toContain('Crimson Pro');
    expect(polish).not.toContain('Oleo Script Swash Caps');
    expect(polish).not.toContain('Zeyada');
  });

  it('starts without setup, problems or saved settings, with collections to show', async () => {
    const c = client();
    expect((await c.setupStatus()).open).toEqual([]);
    expect(await c.listProblems()).toEqual([]);
    const opts = demoOptions();
    expect(opts.settingsStorage).toBeUndefined();
    expect(opts.collections?.map((x) => x.name)).toEqual(['Client brand', 'Cyrillic', 'Variable']);
  });
});
