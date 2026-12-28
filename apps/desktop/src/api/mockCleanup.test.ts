// The TypeScript mock's cleanup (E56.7): the same outcomes as the Rust mock's plan.
import { describe, expect, it } from 'vitest';
import { duplicateSets, type SetFile } from './mockDuplicates';
import cases from '../../../../fixtures/duplicates/set-cases.json';
import { mockPlanCleanup } from './mockCleanup';

const file = (path: string, hash: string, face: number, name: string, system = false): SetFile => ({
  path,
  size: 10,
  hash,
  format: 'ttf',
  source: 1,
  inLibraryFolder: false,
  system,
  faces: [{ face, name, version: '1.0' }],
});

describe('mockPlanCleanup', () => {
  it('plans the keeper rule with active and system copies staying', () => {
    const files = [
      file('/a/A.ttf', 'a', 1, 'A'),
      file('/z/A.ttf', 'a', 2, 'A'),
      file('/a/B.ttf', 'b', 3, 'B'),
      file('/z/B.ttf', 'b', 4, 'B'),
      file('/sys/C.ttf', 'c', 5, 'C', true),
      file('/z/C.ttf', 'c', 6, 'C'),
    ];
    const all = duplicateSets(files, { kind: 'library' });
    const planned = mockPlanCleanup(
      all,
      files,
      { scope: { kind: 'library' } },
      new Map([['/z/B.ttf', 'session']]),
      () => true,
    );
    if ('code' in planned) throw new Error(planned.message);
    expect(planned.sets).toBe(3);
    const of = (p: string) => {
      const r = planned.files.find((f) => f.path === p)!;
      return [r.action, r.reason];
    };
    expect(of('/a/A.ttf')).toEqual(['stays', 'keeper']);
    expect(of('/z/A.ttf')).toEqual(['trash', null]);
    expect(of('/z/B.ttf')).toEqual(['stays', 'active']);
    expect(planned.files.find((f) => f.path === '/z/B.ttf')?.activation?.to).toBe('/a/B.ttf');
    expect(of('/sys/C.ttf')).toEqual(['stays', 'system']);
    expect(of('/z/C.ttf')).toEqual(['stays', 'keeper']);
  });

  it('gives the answer of the shared cases of one name on several fonts (E65.4)', () => {
    const answered = cases.flatMap((c) =>
      'answer' in c && c.answer ? [{ ...c, answer: c.answer }] : [],
    );
    expect(answered).toHaveLength(3);
    for (const c of answered) {
      const files: SetFile[] = c.files.map((f) => ({
        path: f.path,
        size: 10,
        hash: f.hash,
        format: f.format as SetFile['format'],
        source: f.source,
        inLibraryFolder: f.kind === 'libraryFolder',
        system: f.kind === 'system',
        faces: f.faces,
      }));
      const all = duplicateSets(files, { kind: 'library' });
      const planned = mockPlanCleanup(all, files, {}, new Map(), () => true);
      if ('code' in planned) throw new Error(planned.message);
      const paths = (stays: boolean) =>
        planned.files.filter((f) => (f.action === 'stays') === stays).map((f) => f.path);
      expect(paths(true), c.name).toEqual(c.answer.kept.map((k) => k.path).sort());
      expect(paths(false), c.name).toEqual(c.answer.removed);
      for (const k of c.answer.kept as { path: string; sentence?: string }[])
        if (k.sentence)
          expect(planned.files.find((f) => f.path === k.path)?.sentence).toBe(k.sentence);
    }
  });

  it('keeps a pick inside its own font (E65.4)', () => {
    const files = ['/a.ttf', '/b.ttf', '/c.ttf'].map((p, i) => file(p, p, i + 1, 'A'));
    ['roman', 'roman', 'blackletter'].forEach((d, i) => (files[i]!.faces[0]!.drawing = d));
    const all = duplicateSets(files, { kind: 'library' });
    const leaving = (keep: string) => {
      const planned = mockPlanCleanup(
        all,
        files,
        { keepers: [{ set: 'name:A', keep }] },
        new Map(),
        () => true,
      );
      if ('code' in planned) throw new Error(planned.message);
      return planned.files.filter((f) => f.action !== 'stays').map((f) => [f.path, f.kept]);
    };
    expect(leaving('/c.ttf')).toEqual([['/b.ttf', '/a.ttf']]);
    expect(leaving('/b.ttf')).toEqual([['/a.ttf', '/b.ttf']]);
  });

  it('counts no control, space or private use character as a loss (E65.4)', () => {
    const leaving = (characters: string) => {
      const files = ['/a.ttf', '/b.ttf'].map((p, i) => file(p, p, i + 1, 'A'));
      files[0]!.faces[0]!.characters = 'abc';
      files[1]!.faces[0]!.characters = `abc${characters}`;
      const all = duplicateSets(files, { kind: 'library' });
      const planned = mockPlanCleanup(all, files, {}, new Map(), () => true);
      if ('code' in planned) throw new Error(planned.message);
      return planned.files.filter((f) => f.action !== 'stays').map((f) => f.path);
    };
    const noise =
      '\u0001\u0002\u0085\u00a0\u00ad\u200b\u200d\u2003\u2060\u3000\ufe0f\ufeff\ue000\uf8ff\u{e0100}\u{f0000}\u{100000}';
    expect(leaving(noise)).toEqual(['/b.ttf']);
    expect(leaving('def')).toEqual(['/b.ttf']);
    expect(leaving('defg')).toEqual([]);
  });

  it('refuses an unknown set', () => {
    expect(
      mockPlanCleanup([], [], { scope: { kind: 'sets', ids: ['name:X'] } }, new Map(), () => true),
    ).toMatchObject({
      code: 'invalidRequest',
      key: 'duplicateSet.gone',
      message: 'name:X is not a duplicate set any more.',
      params: { set: 'name:X' },
    });
  });
});
