// The duplicate-set rule of the TypeScript mock (E56.1): a copy of
// `fm_core::duplicate_sets` and of the Rust mock's copy.
// `fixtures/duplicates/set-cases.json` runs against all three, so they stay one rule.
import type {
  DuplicateLevel,
  DuplicateScope,
  DuplicateSet,
  DuplicateSetCopy,
  FaceId,
  FontFormat,
  KeeperRecommendation,
  ListDuplicateSetsRequest,
  Paged,
  SourceId,
} from './types';

/** One file the library shows, with its faces in collection order. */
export interface SetFile {
  path: string;
  size: number;
  hash: string;
  format: FontFormat | null;
  source: SourceId;
  inLibraryFolder: boolean;
  system: boolean;
  faces: {
    face: FaceId;
    name: string;
    version: string | null;
    /**
     * What the face draws, as a hint (E65.3): two faces draw alike when their hints are
     * equal; without one the face has no fingerprint.
     */
    drawing?: string | null;
    /** The characters it maps (E65.4); left out, none is known. */
    characters?: string;
  }[];
}

/** Whether the copies draw as several fonts under one name, as `DuplicateSet::several_fonts`. */
export const severalFonts = (set: DuplicateSet): boolean => (set.groups?.length ?? 0) > 1;

/** The most sets one page holds, as fm-core. */
const MAX_PAGE = 500;

/** A digit run by value; past u64 it is u64::MAX, as fm-core parses it. */
const U64_MAX = 18446744073709551615n;
const number = (run: string) => {
  const n = BigInt(run);
  return (n > U64_MAX ? U64_MAX : n).toString();
};

/**
 * `version`, trimmed, when it is a version, else `null`: the rule of
 * `fm_api::library::readable_version` (E65.2). `fixtures/duplicates/version-cases.json`
 * runs against both.
 */
export const readableVersion = (version: string | null | undefined): string | null => {
  const v = version?.trim();
  if (!v) return null;
  const date = /^\d+(?:\/\d|-\d+-\d)/;
  const word = /^(?:version|ver|v|otf)[ \t]*[.:]?[ \t]*(?:release[ \t]*[.:]?[ \t]*)?\d/i;
  return (/^\d/.test(v) ? !date.test(v) : word.test(v)) ? v : null;
};

/**
 * The value two versions are compared by: trimmed, digit runs as numbers, other
 * text lower-cased; `null` for no readable version (its own value). As a string, so
 * equal keys are equal strings.
 */
export const versionKey = (version: string | null): string | null => {
  const v = readableVersion(version);
  if (!v) return null;
  return (v.match(/\d+|\D+/g) ?? [])
    .map((run) => (/^\d/.test(run) ? `#${number(run)}` : `t${run.toLowerCase()}`))
    .join('\u0000');
};

/** Whether `file` is in `scope`; a folder takes its subfolders, compared by path parts. */
export const inScope = (file: SetFile, scope: DuplicateScope): boolean => {
  if (scope.kind === 'library') return true;
  if (scope.kind === 'source') return file.source === scope.source;
  const parts = (p: string) => p.split(/[\\/]+/).filter((x, i) => x !== '' || i === 0);
  const folder = parts(scope.path);
  const path = parts(file.path);
  return folder.length <= path.length && folder.every((x, i) => x === path[i]);
};

interface Draft {
  id: string;
  level: DuplicateLevel;
  name: string | null;
  members: { file: number; face: number | null }[];
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One copy of a set, as `drawingGroups` looks at it. */
interface DrawnCopy {
  path: string;
  hash: string;
  drawing: string | null;
}

/**
 * The copies of one set that draw alike, as groups, and whether files that differ were put
 * together without a comparison: the rule of `fm_api::library::drawing_groups` (E65.3).
 */
export const drawingGroups = (copies: DrawnCopy[]): { groups: string[][]; blank: boolean } => {
  const files = new Map<string, { paths: string[]; drawing: string | null }>();
  for (const c of copies.slice().sort((a, b) => byString(a.path, b.path))) {
    const file = files.get(c.hash);
    if (file) {
      file.paths.push(c.path);
      file.drawing ??= c.drawing;
    } else files.set(c.hash, { paths: [c.path], drawing: c.drawing });
  }
  // Equal hints draw alike, so a group is a hint; the copies without one stay together.
  const byDrawing = new Map<string | null, string[]>();
  for (const f of files.values())
    byDrawing.set(f.drawing, [...(byDrawing.get(f.drawing) ?? []), ...f.paths]);
  const groups = [...byDrawing.values()].map((g) => g.sort(byString));
  groups.sort((a, b) => b.length - a.length || byString(a[0]!, b[0]!));
  return { groups, blank: [...files.values()].filter((f) => f.drawing == null).length > 1 };
};

/**
 * Every duplicate set among `files` with a copy in `scope`, sets by PostScript name
 * (case-insensitive, then exact, then id), copies by path.
 */
export const duplicateSets = (
  files: SetFile[],
  scope: DuplicateScope,
  decided: ReadonlySet<string> = new Set(),
): DuplicateSet[] => {
  const byName = new Map<string, { file: number; face: number }[]>();
  files.forEach((file, fi) => {
    const seen = new Set<string>();
    file.faces.forEach((face, k) => {
      if (face.name && !seen.has(face.name)) {
        seen.add(face.name);
        byName.set(face.name, [...(byName.get(face.name) ?? []), { file: fi, face: k }]);
      }
    });
  });
  const drafts: Draft[] = [];
  for (const name of [...byName.keys()].sort(byString)) {
    const members = byName.get(name)!;
    if (new Set(members.map((m) => files[m.file]!.hash)).size < 2) continue;
    const versions = new Set(
      members.map((m) => versionKey(files[m.file]!.faces[m.face]!.version) ?? '\u0001none'),
    );
    drafts.push({
      id: `name:${name}`,
      level: versions.size === 1 ? 'sameVersion' : 'otherVersion',
      name,
      members,
    });
  }
  const named = drafts.slice();
  const byHash = new Map<string, number[]>();
  files.forEach((file, fi) => byHash.set(file.hash, [...(byHash.get(file.hash) ?? []), fi]));
  const holds = (d: Draft, members: number[]) =>
    members.every((fi) => d.members.some((m) => m.file === fi));
  for (const hash of [...byHash.keys()].sort(byString)) {
    const members = byHash.get(hash)!;
    if (members.length < 2) continue;
    const names = new Set(files[members[0]!]!.faces.map((f) => f.name).filter((n) => n));
    const covered =
      names.size > 0 &&
      [...names].every((name) => named.some((d) => d.name === name && holds(d, members)));
    if (covered) continue;
    const first = (fi: number) => {
      const k = files[fi]!.faces.findIndex((f) => f.name);
      return k < 0 ? null : k;
    };
    const withName = members.find((fi) => first(fi) != null);
    drafts.push({
      id: `identical:${hash}`,
      level: 'identical',
      name: withName == null ? null : files[withName]!.faces[first(withName)!]!.name,
      members: members.map((fi) => ({
        file: fi,
        face: first(fi) ?? (files[fi]!.faces.length ? 0 : null),
      })),
    });
  }
  // A set answered "not duplicates" or "keep both" for exactly its files (E56.8).
  const listed = drafts.filter(
    (d) =>
      !decided.has(
        decisionKey(
          d.id,
          d.members.map((m) => files[m.file]!.hash),
        ),
      ),
  );
  const setsOf = new Map<number, string[]>();
  for (const d of listed)
    for (const m of d.members) setsOf.set(m.file, [...(setsOf.get(m.file) ?? []), d.id]);
  const out = listed
    .filter((d) => d.members.some((m) => inScope(files[m.file]!, scope)))
    .map((d): DuplicateSet => {
      const members = d.members
        .slice()
        .sort((a, b) => byString(files[a.file]!.path, files[b.file]!.path));
      const copies = members.map((m): DuplicateSetCopy => {
        const file = files[m.file]!;
        const face = m.face == null ? undefined : file.faces[m.face];
        return {
          path: file.path,
          size: file.size,
          hash: file.hash,
          face: face?.face ?? null,
          version: face?.version ?? null,
          versionReadable: face?.version?.trim() ? readableVersion(face.version) != null : null,
          format: file.format,
          source: file.source,
          inLibraryFolder: file.inLibraryFolder,
          system: file.system,
          inScope: inScope(file, scope),
          identicalWith: members
            .filter((o) => o.file !== m.file && files[o.file]!.hash === file.hash)
            .map((o) => files[o.file]!.path),
          otherSets: (setsOf.get(m.file) ?? []).filter((id) => id !== d.id).sort(byString),
          // The facts come from fm-core's index; the sample has none (E56.2).
          facts: null,
        };
      });
      const { groups, blank } = drawingGroups(
        members.map((m) => ({
          path: files[m.file]!.path,
          hash: files[m.file]!.hash,
          drawing: (m.face == null ? null : files[m.file]!.faces[m.face]!.drawing) ?? null,
        })),
      );
      return {
        id: d.id,
        level: d.level,
        postscriptName: d.name,
        formatsDiffer: new Set(copies.map((c) => c.format)).size > 1,
        copies,
        groups,
        drawingNotCompared: blank,
        // The keeper policy needs the facts of fm-core's index (E56.4).
        recommendation: null,
      };
    });
  const key = (s: DuplicateSet) => s.postscriptName;
  return out.sort((a, b) => {
    const na = key(a);
    const nb = key(b);
    if ((na == null) !== (nb == null)) return na == null ? 1 : -1;
    return (
      byString(na?.toLowerCase() ?? '', nb?.toLowerCase() ?? '') ||
      byString(na ?? '', nb ?? '') ||
      byString(a.id, b.id)
    );
  });
};

/**
 * The bytes removing the recommended copies frees, as `DuplicateSet::frees`: the
 * recommendation's `remove` copies; without one (the mocks) every copy outside the
 * system folders but the largest.
 */
export const setFrees = (set: DuplicateSet): number => {
  const cap = (n: number) => Math.min(n, 0xffff_ffff);
  if (set.recommendation)
    return cap(
      set.recommendation.remove.reduce(
        (n, r) => n + (set.copies.find((c) => c.path === r.path)?.size ?? 0),
        0,
      ),
    );
  const sizes = set.copies.filter((c) => !c.system).map((c) => c.size);
  const total = cap(sizes.reduce((n, x) => n + x, 0));
  return Math.max(0, total - Math.max(0, ...sizes));
};

/** Whether `set` passes `req.filter`, as `DuplicateSetFilter::matches`. */
const matches = (
  set: DuplicateSet,
  req: ListDuplicateSetsRequest,
  drafted: ReadonlySet<string>,
) => {
  const f = req.filter ?? {};
  const r = set.recommendation;
  return (
    (!f.levels?.length || f.levels.includes(set.level)) &&
    !(f.oneFont && severalFonts(set)) &&
    (f.format == null || set.copies.some((c) => c.format === f.format)) &&
    (f.recommendation == null ||
      (f.recommendation === 'severalFonts'
        ? severalFonts(set)
        : r != null &&
          (f.recommendation === 'keepBoth'
            ? r.outcome === 'keepBoth'
            : r.outcome !== 'keepBoth' && r.outcome !== 'allSystem' && r.remove.length > 0))) &&
    !(f.undecided && drafted.has(set.id)) &&
    (!f.ids?.length || f.ids.includes(set.id))
  );
};

/**
 * The key a decision about a set is remembered by: its id and one hash per copy, sorted,
 * as `fm_api::cleanup::decision_key` makes it.
 */
export const decisionKey = (set: string, hashes: string[]): string =>
  `${set}|${hashes.slice().sort(byString).join(',')}`;

/** The key a decision about `set` is remembered by. */
export const setKey = (set: DuplicateSet): string =>
  decisionKey(
    set.id,
    set.copies.map((c) => c.hash),
  );

/**
 * The page `req` asks for of the sets among `files`: without the sets answered for
 * exactly their files (`decided`, E56.8), filtered and sorted as `DuplicateSet::page`;
 * `drafted` holds the sets the cleanup draft has a decision for (E56.11). The mock
 * recommends nothing itself; `recommendations` are ready answers by set id (E65.6).
 */
export const listDuplicateSets = (
  files: SetFile[],
  req: ListDuplicateSetsRequest,
  decided: ReadonlySet<string> = new Set(),
  drafted: ReadonlySet<string> = new Set(),
  recommendations: Readonly<Record<string, KeeperRecommendation>> = {},
): Paged<DuplicateSet> => {
  const all = duplicateSets(files, req.scope ?? { kind: 'library' }, decided)
    .map((s) => ({ ...s, recommendation: recommendations[s.id] ?? null }))
    .filter((s) => matches(s, req, drafted));
  const name = (s: DuplicateSet) => s.postscriptName ?? '';
  const byName = (a: DuplicateSet, b: DuplicateSet) =>
    byString(name(a), name(b)) || byString(a.id, b.id);
  // A stable sort, as Rust's `sort_by_cached_key`; by name the listing's own order.
  if (req.sort === 'frees') all.sort((a, b) => setFrees(b) - setFrees(a) || byName(a, b));
  else if (req.sort === 'copies')
    all.sort((a, b) => b.copies.length - a.copies.length || byName(a, b));
  const offset = req.page?.offset ?? 0;
  const limit = Math.min(req.page?.limit ?? 100, MAX_PAGE);
  return { items: all.slice(offset, offset + limit), total: all.length };
};
