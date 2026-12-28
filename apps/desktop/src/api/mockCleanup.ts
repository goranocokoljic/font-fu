// The cleanup plan of the TypeScript mock (E56.7): a copy of the Rust mock's
// `mock/cleanup.rs`. With no index, no disk and no facts, each set's keeper is the
// user's pick or the E8.1 keeper rule's (`DuplicateGroup::choose_keeper`); a system
// copy and an active copy stay (an active identical copy can move its activation),
// a file another set keeps stays, and a folder pair plans the identical copies of
// the removed side only. As in fm-core each group of copies that draw alike has its
// own keeper, and a copy with characters the kept copies lack stays (E65.4).
import { coded } from './errorKeys';
import { readableVersion, severalFonts, type SetFile } from './mockDuplicates';
import type {
  ActivationMode,
  ApiError,
  CleanupAction,
  CleanupFile,
  DuplicateSet,
  DuplicateSetCopy,
  FaceId,
  PlanCleanupRequest,
  StayReason,
} from './types';

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Version parts: digit runs as numbers, other text lower-cased. */
const parts = (v: string | null): (bigint | string)[] | null => {
  const t = readableVersion(v);
  if (!t) return null;
  return (t.match(/\d+|\D+/g) ?? []).map((r) => (/^\d/.test(r) ? BigInt(r) : r.toLowerCase()));
};

/** Newer first; equal when either has no readable version (E65.2). */
const byVersion = (a: string | null, b: string | null): number => {
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return 0;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [p, q] = [x[i], y[i]];
    if (p === undefined) return 1;
    if (q === undefined) return -1;
    if (p === q) continue;
    // A number ranks before text, as Rust's enum order (Number, Text).
    if (typeof p !== typeof q) return typeof p === 'bigint' ? 1 : -1;
    return p > q ? -1 : 1;
  }
  return 0;
};

/** The default format order by the file's extension, as `format_from_extension`. */
const formatRank = (path: string): number => {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const order = [['otf'], ['ttf', 'ttc', 'otc'], ['woff2'], ['woff'], ['pfb', 'pfa', 'pfm']];
  const i = order.findIndex((exts) => exts.includes(ext));
  return i < 0 ? order.length : i;
};

/**
 * `copies` outside the system folders, best first: the better one of the best copy with a
 * readable version and the best without, again and again, as
 * `fm_api::library::rank_copies` (the version alone gives no order across the two).
 */
const ranked = (copies: DuplicateSetCopy[]): string[] => {
  const compare = (a: DuplicateSetCopy, b: DuplicateSetCopy) =>
    byVersion(a.version, b.version) ||
    formatRank(a.path) - formatRank(b.path) ||
    Number(b.inLibraryFolder) - Number(a.inLibraryFolder) ||
    byString(a.path, b.path);
  const line = (readable: boolean) =>
    copies
      .filter((c) => !c.system && (readableVersion(c.version) != null) === readable)
      .sort(compare);
  const [versions, others] = [line(true), line(false)];
  const out: string[] = [];
  while (versions.length || others.length) {
    const [a, b] = [versions[0], others[0]];
    const next = !b || (a && compare(a, b) <= 0) ? versions : others;
    out.push(next.shift()!.path);
  }
  return out;
};

/** The keeper of `set` as one font, among its copies outside the system folders. */
export const mockKeeper = (set: DuplicateSet): string | null => ranked(set.copies)[0] ?? null;

/** The most characters a copy can have alone, as `fm_api::library::CHARACTER_ALLOWANCE`. */
const CHARACTER_ALLOWANCE = 3;

/** Whether the character guard counts `c`, as `fm_api::library::character_counts`. */
const counts = (c: string) =>
  !/^(?:\s|\p{Cc}|\p{Co}|\u00ad|[\u200b-\u200f]|[\u2060-\u2064]|\p{Variation_Selector})$/u.test(c);

/** What a set keeps: per copy the keeper of its group, and why a copy that is kept stays. */
export interface MockAnswer {
  keepers: Map<string, string>;
  keep: Map<string, { reason: StayReason; sentence: string }>;
}

/** The characters of each face the files hold. */
export const charactersOf = (files: SetFile[]): Map<FaceId, string> =>
  new Map(files.flatMap((f) => f.faces.map((x) => [x.face, x.characters ?? ''] as const)));

/** The copies `set` keeps, group by group; `picks` are the user's keepers. */
export const mockAnswer = (
  set: DuplicateSet,
  picks: string[],
  characters: Map<FaceId, string>,
): MockAnswer => {
  const out: MockAnswer = { keepers: new Map(), keep: new Map() };
  const several = severalFonts(set);
  for (const group of several ? set.groups! : [set.copies.map((c) => c.path)]) {
    const copies = set.copies.filter((c) => group.includes(c.path));
    const of = (path: string) => {
      const face = copies.find((c) => c.path === path)?.face;
      return [...((face != null && characters.get(face)) || '')].filter(counts);
    };
    let left = ranked(copies);
    const keeper = picks.find((p) => group.includes(p)) ?? left[0];
    if (keeper === undefined) continue;
    for (const path of group) out.keepers.set(path, keeper);
    out.keep.set(
      keeper,
      several && group.length === 1
        ? { reason: 'lastCopy', sentence: DRAWS_DIFFERENTLY }
        : { reason: 'keeper', sentence: SENTENCES.keeper! },
    );
    left = left.filter((p) => p !== keeper);
    // The character guard: the copy with the most characters no kept copy has stays,
    // until no copy has more than the allowance.
    const held = new Set(of(keeper));
    for (const c of copies) if (c.system) for (const x of of(c.path)) held.add(x);
    for (;;) {
      let richest: { path: string; count: number } | null = null;
      for (const path of left) {
        const count = new Set(of(path).filter((c) => !held.has(c))).size;
        if (count > CHARACTER_ALLOWANCE && count > (richest?.count ?? 0)) richest = { path, count };
      }
      if (!richest) break;
      const { path, count } = richest;
      for (const x of of(path)) held.add(x);
      left = left.filter((p) => p !== path);
      out.keep.set(path, {
        reason: 'lastCopy',
        sentence: `Kept: it has ${count} characters the kept copy does not have.`,
      });
    }
  }
  return out;
};

/** A plan that names a set that is gone: refused as an invalid plan, as the core does. */
const planSetGone = (set: string): ApiError => ({
  ...coded('duplicateSet.gone', { set }),
  code: 'invalidRequest',
});

const name = (path: string) => path.split(/[\\/]/).pop() ?? path;

const SENTENCES: Partial<Record<StayReason, string>> = {
  keeper: 'Stays: it is the copy that is kept.',
  active: 'Stays: this copy is active. Deactivate it first, then move it.',
  system: 'Stays: in a system font folder. Font Fu never moves system fonts.',
  keptByOtherSet: "Stays: this file also holds another font, and that font's copy here is kept.",
  outsideScope: 'Stays: it is outside the folder or source you clean up.',
  onlyHere: 'Stays: it has no copy in the folder that is kept.',
};

/** Why the only copy of its group in a set of several fonts stays (E65.4). */
const DRAWS_DIFFERENTLY = 'Kept: it draws differently from the other copies of this name.';

const under = (path: string, dir: string) => {
  const split = (p: string) => p.split(/[\\/]+/).filter((x, i) => x !== '' || i === 0);
  const [d, p] = [split(dir), split(path)];
  return d.length <= p.length && d.every((x, i) => x === p[i]);
};

/**
 * The planned files and the number of sets, or the refusal; `library` holds the
 * characters of the faces.
 */
export const mockPlanCleanup = (
  all: DuplicateSet[],
  library: SetFile[],
  req: PlanCleanupRequest,
  active: Map<string, ActivationMode>,
  inScope: (path: string) => boolean,
): { sets: number; files: CleanupFile[] } | ApiError => {
  for (const k of req.keepers ?? []) {
    const set = all.find((s) => s.id === k.set);
    if (!set) return planSetGone(k.set);
    if (!set.copies.some((c) => c.path === k.keep))
      return coded('duplicateSet.notACopy', { path: k.keep, set: k.set });
  }
  const characters = charactersOf(library);
  const answerOf = (set: DuplicateSet) =>
    mockAnswer(
      set,
      (req.keepers ?? []).filter((k) => k.set === set.id).map((k) => k.keep),
      characters,
    );
  const [action, verb]: [CleanupAction, string] =
    req.removeAs === 'hide' ? ['hide', 'Is hidden'] : ['trash', 'Goes to the trash'];
  const row = (set: DuplicateSet, c: DuplicateSetCopy, kept: string | null): CleanupFile => ({
    path: c.path,
    size: c.size,
    hash: c.hash,
    faces: c.face === null ? [] : [c.face],
    set: set.id,
    level: set.level,
    action: 'stays',
    reason: null,
    kept,
    alsoKept: [],
    sentence: '',
    activation: null,
  });
  const scope = req.scope ?? { kind: 'library' };
  const seen = new Set<string>();
  const files: CleanupFile[] = [];
  if (scope.kind === 'folderPair') {
    if (scope.keep === scope.remove) return coded('folderPair.sameFolder');
    const sets = new Set<string>();
    for (const set of all)
      for (const c of set.copies.filter((c) => under(c.path, scope.remove))) {
        if (seen.has(c.path)) continue;
        seen.add(c.path);
        const twin = set.copies.find((o) => o.hash === c.hash && under(o.path, scope.keep));
        const r = row(set, c, twin?.path ?? null);
        if (twin && !c.system && !active.has(c.path)) {
          r.action = action;
          r.sentence = `${verb}; ${name(twin.path)} stays in ${scope.keep}.`;
          sets.add(set.id);
        } else {
          const why: StayReason = !twin ? 'onlyHere' : c.system ? 'system' : 'active';
          r.reason = why;
          r.sentence = SENTENCES[why] ?? 'Stays.';
        }
        files.push(r);
      }
    files.sort((a, b) => byString(a.set, b.set) || byString(a.path, b.path));
    return { sets: sets.size, files };
  }
  let selected: DuplicateSet[];
  if (scope.kind === 'sets') {
    selected = [];
    for (const id of scope.ids) {
      const s = all.find((s) => s.id === id);
      if (!s) return planSetGone(id);
      if (!selected.includes(s)) selected.push(s);
    }
  } else selected = all.filter((s) => s.copies.some((c) => inScope(c.path)));
  for (const set of selected) {
    const decided = answerOf(set);
    for (const c of set.copies) {
      if (seen.has(c.path)) continue;
      seen.add(c.path);
      const kept = decided.keepers.get(c.path) ?? null;
      const stays = decided.keep.get(c.path);
      const r = row(set, c, kept);
      const keptElsewhere = c.otherSets.some((o) => {
        const s = all.find((x) => x.id === o);
        return !!s && answerOf(s).keep.has(c.path);
      });
      const mode = active.get(c.path);
      const identical = set.level === 'identical';
      let why: StayReason | null = null;
      if (stays) why = stays.reason;
      else if (c.system || kept === null) why = 'system';
      else if (!inScope(c.path)) why = 'outsideScope';
      else if (keptElsewhere) why = 'keptByOtherSet';
      else if (mode) {
        const planned = req.moveActivations ?? false;
        if (identical) r.activation = { to: kept, mode, planned };
        if (!(planned && identical)) why = 'active';
      }
      if (why) {
        r.reason = why;
        r.sentence = stays?.sentence ?? SENTENCES[why] ?? 'Stays.';
      } else {
        r.action = action;
        r.sentence = `${verb}; ${kept ? name(kept) : ''} stays.`;
      }
      files.push(r);
    }
  }
  return { sets: selected.length, files };
};
