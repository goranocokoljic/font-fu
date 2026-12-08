import { defineStore } from 'pinia';
import { ref, shallowReactive, shallowRef } from 'vue';
import { useClient, type FmClient, type Unsubscribe } from '../api/client';
import type {
  Family,
  ApiError,
  Event,
  FaceId,
  FaceSummary,
  FamilyId,
  FamilyOrder,
  FamilySummary,
} from '../api/types';

/**
 * Families fetched per `listFamilies` call. The API builds the whole list for every call, so
 * a small page costs a library of 27,000 families 54 lists (4 s) where 6 do (0.6 s).
 */
const PAGE = 5000;

/**
 * The families of the library, in the API's order, and the faces of the families
 * the list has needed so far. Only family summaries load up front; the faces of a
 * family are fetched when its row comes on screen or it is expanded, so 10,000
 * families cost 20 requests, not 10,000. `order` is the API order the families
 * come in (the detail list's sort column); `null` is the API's default.
 */
/** More families than this in one user-data change are read as the whole list. */
const USER_DATA_FAMILIES = 24;

export const useLibraryStore = defineStore('library', () => {
  /**
   * The families as the API listed them last. Stores that read the library again when this
   * list changes (search, the counts) watch it, so a rating held below never touches it.
   */
  const families = shallowRef<FamilySummary[]>([]);
  /**
   * Ratings the user set that no read of the list has caught up with yet: the rating to
   * show, and the list read (`listGeneration`) the write was done before; null while the
   * write is on its way. In a large library a read takes seconds and the API answers one
   * call at a time, so the star shows the click at once and a read that started before the
   * write cannot bring the old rating back.
   */
  const held = shallowRef<ReadonlyMap<FamilyId, { rating: number | null; before: number | null }>>(
    new Map(),
  );
  /** `list` with the ratings the user set since it was read. */
  function withHeldRatings(list: FamilySummary[]): FamilySummary[] {
    const now = held.value;
    if (!now.size) return list;
    return list.map((f) => {
      const mine = now.get(f.id);
      return mine && f.rating !== mine.rating ? { ...f, rating: mine.rating } : f;
    });
  }
  /** A list read that started as `round` landed: it holds every write done before it. */
  function settleRatings(round: number): void {
    const rest = new Map(held.value);
    for (const [id, h] of rest) if (h.before !== null && round > h.before) rest.delete(id);
    if (rest.size !== held.value.size) held.value = rest;
  }
  /** Faces by family, filled by `facesOf`. Reading one key tracks only that family. */
  const faces = shallowReactive(new Map<FamilyId, FaceSummary[]>());
  /** Families whose faces could not be fetched; not asked again until a refresh. */
  const failed = shallowReactive(new Set<FamilyId>());
  const loaded = ref(false);
  const error = ref<ApiError | null>(null);
  const order = shallowRef<FamilyOrder | null>(null);
  let unsubscribe: Promise<Unsubscribe> | undefined;
  /** The read of the list that `load` started and that has not ended yet. */
  let firstList: Promise<void> | undefined;
  /** A view said it loads the list as it mounts (`expectLoad`): ends when that read has. */
  let expected: { promise: Promise<void>; done: () => void } | undefined;
  /** Bumped by every refresh; face answers to an older one are dropped. */
  let generation = 0;
  /** Bumped by every family list request; answers to an older one are dropped. */
  let listGeneration = 0;
  /** The library changed: the next family list that arrives also forgets the faces. */
  let facesStale = false;
  /** Bumped by every activation change; answers to an older one are dropped. */
  let activationRound = 0;
  /** Faces changed by activation rounds that have not finished yet. */
  const unsettled = new Set<FaceId>();
  const pending = new Map<FamilyId, Promise<FaceSummary[]>>();
  /**
   * Bumped for one family when a watcher change makes its faces stale (E51.2): an
   * answer asked before is dropped, as a refresh drops every older answer.
   */
  const familyRound = new Map<FamilyId, number>();
  /** Bumped by every watcher change; an older one's family list is dropped. */
  let watchRound = 0;
  /** Faces removed or changed by watcher changes whose list has not landed yet. */
  const watchTouched = new Set<FaceId>();

  /** Reads of the whole family list that have not ended yet. */
  let listReads = 0;
  /** Bumped for one family by every read of its user data; an older answer is dropped. */
  const userDataRound = new Map<FamilyId, number>();

  /** Every family, in the order `by` (the API default when `null`). */
  async function listAll(client: FmClient, by: FamilyOrder | null): Promise<FamilySummary[]> {
    const list: FamilySummary[] = [];
    listReads++;
    try {
      for (let offset = 0; ; offset += PAGE) {
        const page = await client.listFamilies({
          page: { offset, limit: PAGE },
          ...(by ? { order: by } : {}),
        });
        list.push(...page.items);
        if (!page.items.length || list.length >= page.total) break;
      }
    } finally {
      listReads--;
    }
    return list;
  }

  /**
   * Fetches the family list in the current order. After a library change it also
   * forgets the faces; a new order alone keeps them, the families did not change.
   */
  async function fetchFamilies(): Promise<void> {
    const mine = ++listGeneration;
    const client = useClient();
    try {
      let list: FamilySummary[];
      let round: number;
      // An activation change during the fetch may have been missed by its pages; fetch again.
      do {
        round = activationRound;
        list = await listAll(client, order.value);
      } while (round !== activationRound && mine === listGeneration);
      if (mine !== listGeneration) return;
      settleRatings(mine);
      families.value = list;
      if (facesStale) {
        facesStale = false;
        faces.clear();
        failed.clear();
        unsettled.clear();
        pending.clear();
      }
      error.value = null;
    } catch (e) {
      if (mine === listGeneration) error.value = e as ApiError;
    } finally {
      if (mine === listGeneration) loaded.value = true;
    }
  }

  async function refresh(): Promise<void> {
    generation += 1;
    watchTouched.clear();
    facesStale = true;
    await fetchFamilies();
  }

  /** Orders the families by `next`; fetches them again once the store has loaded. */
  async function setOrder(next: FamilyOrder | null): Promise<void> {
    const now = order.value;
    if (
      now?.by === next?.by &&
      !!now?.descending === !!next?.descending &&
      (now?.seed ?? 0) === (next?.seed ?? 0)
    )
      return;
    order.value = next;
    if (unsubscribe) await fetchFamilies();
  }

  /** Asks for the faces of a family; the answer is kept unless something newer superseded it. */
  function request(id: FamilyId): Promise<FaceSummary[]> {
    const mine = generation;
    const round = familyRound.get(id) ?? 0;
    const current = () => mine === generation && round === (familyRound.get(id) ?? 0);
    const asked: Promise<FaceSummary[]> = useClient()
      .getFamily(id)
      .then(
        (family) => {
          if (current()) {
            faces.set(id, family.faces);
            failed.delete(id);
            if (pending.get(id) === asked) pending.delete(id);
          }
          return family.faces;
        },
        (e: unknown) => {
          if (current()) {
            failed.add(id);
            if (pending.get(id) === asked) pending.delete(id);
          }
          throw e;
        },
      );
    pending.set(id, asked);
    return asked;
  }

  /** The faces of a family, fetched once (per library version) however often it is asked. */
  function facesOf(id: FamilyId): Promise<FaceSummary[]> {
    const known = faces.get(id);
    if (known) return Promise.resolve(known);
    return pending.get(id) ?? request(id);
  }

  /** Whether a family's row changed in a way that changes its faces. */
  function facesMoved(before: FamilySummary | undefined, after: FamilySummary): boolean {
    if (!before) return true;
    return (
      before.styleCount !== after.styleCount ||
      JSON.stringify(before.styles ?? null) !== JSON.stringify(after.styles ?? null)
    );
  }

  /**
   * The folder watcher added, removed or changed faces (E51.2): reloads the family list and,
   * in place, the faces of only the families concerned. Every other family keeps its loaded
   * faces, so an expanded family keeps its style rows, the selection keeps them and the
   * view's scroll anchor stays where it was. A family is concerned when it held a removed or
   * changed face, or its row now counts other styles (a face was added to it).
   */
  async function applyWatcherChange(
    removed: readonly FaceId[],
    updated: readonly FaceId[],
  ): Promise<void> {
    // A refresh on its way forgets every face anyway.
    if (facesStale) return refresh();
    const mine = generation;
    const round = ++watchRound;
    const listRound = ++listGeneration;
    const by = order.value;
    // A newer change supersedes this one, so it must also refetch this one's families.
    for (const id of [...removed, ...updated]) watchTouched.add(id);
    const touched = watchTouched;
    // Activation rounds that started before this change; one landing during the fetch may have
    // been missed by its pages, so the list is fetched again (as `fetchFamilies` does).
    let activated: number;
    try {
      let list: FamilySummary[];
      do {
        activated = activationRound;
        list = await listAll(useClient(), by);
      } while (activated !== activationRound && mine === generation && round === watchRound);
      if (mine !== generation || round !== watchRound) return;
      // A new order fetched the list again meanwhile: that answer cannot tell which faces
      // this change made stale, so the library is read afresh.
      if (listRound !== listGeneration) return refresh();
      const before = new Map(families.value.map((f) => [f.id, f]));
      const after = new Map(list.map((f) => [f.id, f]));
      settleRatings(listRound);
      families.value = list;
      error.value = null;
      loaded.value = true;
      const known = new Set<FamilyId>([...faces.keys(), ...pending.keys(), ...failed]);
      for (const id of known) {
        const now = after.get(id);
        const stale =
          !now ||
          facesMoved(before.get(id), now) ||
          (faces.get(id) ?? []).some((f) => touched.has(f.id) || unsettled.has(f.id)) ||
          // A family asked for and not answered yet may hold a changed face.
          (pending.has(id) && touched.size > 0);
        if (!stale) continue;
        familyRound.set(id, (familyRound.get(id) ?? 0) + 1);
        pending.delete(id);
        failed.delete(id);
        if (!now) faces.delete(id);
        // Asked again; the faces on screen stay until the answer arrives.
        else void request(id).catch(() => undefined);
      }
      watchTouched.clear();
      // This change superseded the activation rounds before it (see `refreshActivation`):
      // their faces were asked for again above, with the list that holds their state.
      if (activated === activationRound) unsettled.clear();
    } catch (e) {
      if (mine === generation && round === watchRound) error.value = e as ApiError;
    }
  }

  /**
   * Faces were activated or deactivated: reloads the family summaries (their
   * activation state) and the loaded faces of the families concerned, in place,
   * so expanded families keep their rows and the list keeps its cursor.
   */
  async function refreshActivation(changed: readonly FaceId[]): Promise<void> {
    const mine = generation;
    const round = ++activationRound;
    const by = order.value;
    // A watcher change after this round started (E51.2) reads the list and the faces again,
    // with this round's state in them: an answer of this round must not overwrite them.
    const watch = watchRound;
    const live = () => mine === generation && round === activationRound && watch === watchRound;
    // A new order fetches the list again; an answer in the old order must not win.
    const current = () => live() && by === order.value;
    const client = useClient();
    // A newer round supersedes this one, so it must also refetch this one's faces.
    for (const id of changed) unsettled.add(id);
    try {
      const list = await listAll(client, by);
      if (current()) families.value = list;
      if (!live()) return;
      const stale = [...faces]
        .filter(([, fs]) => fs.some((f) => unsettled.has(f.id)))
        .map(([id]) => id);
      await Promise.all(
        stale.map(async (id) => {
          const family = await client.getFamily(id);
          if (live()) faces.set(id, family.faces);
        }),
      );
      if (live()) unsettled.clear();
    } catch {
      // The list keeps the state it had; the next refresh brings it up to date.
    }
  }

  /**
   * Shows `stars` on `rated` from now on, before the API has it. The caller says how the
   * write ended: `written` lets the next read of the list take over, `refused` shows the
   * ratings the list has. A newer hold on a family wins over an older one's ending.
   */
  function holdRating(
    rated: readonly FamilyId[],
    stars: number,
  ): { written: () => void; refused: () => void } {
    const rating = stars > 0 ? stars : null;
    const marks = new Map<FamilyId, { rating: number | null; before: number | null }>();
    const next = new Map(held.value);
    for (const id of rated) {
      const mark = { rating, before: null };
      marks.set(id, mark);
      next.set(id, mark);
    }
    held.value = next;
    const end = (before: number | null): void => {
      const rest = new Map(held.value);
      for (const [id, mark] of marks) {
        if (rest.get(id) !== mark) continue;
        if (before === null) rest.delete(id);
        else rest.set(id, { rating, before });
      }
      held.value = rest;
    };
    return { written: () => end(listGeneration), refused: () => end(null) };
  }

  /**
   * Only what the user says about `ids` changed (a rating, a tag, a note): reads those
   * families again and puts them in their rows. Nothing else is read: in a library of
   * 27,000 families the whole list is 54 pages, and every other call waits behind them.
   *
   * The whole list is read as before when that is the only safe answer: many families, a
   * chosen order (a row may move), a list read on its way (it may bring the old row back),
   * or a family that is asked for or not listed.
   */
  async function applyUserData(
    ids: readonly FamilyId[],
    updated: readonly FaceId[],
  ): Promise<void> {
    const listed = new Set(families.value.map((f) => f.id));
    if (
      facesStale ||
      listReads > 0 ||
      order.value ||
      ids.length > USER_DATA_FAMILIES ||
      ids.some((id) => pending.has(id) || !listed.has(id))
    )
      return applyWatcherChange([], updated);
    const mine = generation;
    const list = listGeneration;
    const rounds = new Map<FamilyId, number>();
    for (const id of ids) {
      const round = (userDataRound.get(id) ?? 0) + 1;
      userDataRound.set(id, round);
      rounds.set(id, round);
    }
    const client = useClient();
    let read: Family[];
    try {
      read = await Promise.all(ids.map((id) => client.getFamily(id)));
    } catch {
      return applyWatcherChange([], updated);
    }
    if (mine !== generation) return;
    // The list was read again meanwhile, perhaps before the write: read it once more.
    if (list !== listGeneration || listReads > 0) return applyWatcherChange([], updated);
    const now = new Map<FamilyId, Family>();
    for (const family of read)
      if (userDataRound.get(family.summary.id) === rounds.get(family.summary.id))
        now.set(family.summary.id, family);
    if (!now.size) return;
    families.value = families.value.map((f) => now.get(f.id)?.summary ?? f);
    const rest = new Map(held.value);
    for (const [id, family] of now) {
      if (faces.has(id)) faces.set(id, family.faces);
      // The list has the rating the click showed: the hold has done its work.
      const mark = rest.get(id);
      if (mark && mark.rating === (family.summary.rating ?? null)) rest.delete(id);
    }
    if (rest.size !== held.value.size) held.value = rest;
  }

  function onEvent(event: Event): void {
    if (event.type === 'libraryChanged' && event.userDataOf?.length) {
      void applyUserData(event.userDataOf, event.updated);
      return;
    }
    // Faces that only changed (the watcher's, or a rating, a tag, a note): the list is read
    // again in place, so every row stays where it is. Only new or lost faces start afresh.
    const inPlace =
      event.type === 'libraryChanged' &&
      (event.fromWatcher || (!event.added.length && !event.removed.length));
    if (event.type === 'libraryChanged' && inPlace)
      void applyWatcherChange(event.removed, event.updated);
    else if (event.type === 'libraryChanged' || event.type === 'scanFinished') void refresh();
    else if (event.type === 'activationChanged')
      void refreshActivation([...event.activated, ...event.deactivated]);
  }

  /**
   * Subscribes to library changes (once) and loads the families. Still subscribed with a
   * good list (the library view and a family page hand over to each other): the events
   * kept it current, and a refresh would forget the faces and with them a selected style.
   */
  async function load(): Promise<void> {
    if (unsubscribe && loaded.value && !error.value) {
      loadCame();
      return;
    }
    const read = (async () => {
      unsubscribe ??= useClient().onEvent(onEvent);
      await unsubscribe.catch(() => undefined);
      await refresh();
    })();
    const ended = read.then(
      () => undefined,
      () => undefined,
    );
    firstList = ended;
    void ended.then(() => {
      if (firstList === ended) firstList = undefined;
      loadCame();
    });
    await read;
  }

  function loadCame(): void {
    expected?.done();
    expected = undefined;
  }

  /**
   * A view says in its setup that it calls `load` when it mounts. Its children mount before
   * it, and what they ask `listed` for must wait for that read too, not go ahead of it.
   */
  function expectLoad(): void {
    if (firstList || expected || (unsubscribe && loaded.value && !error.value)) return;
    let done = (): void => undefined;
    const promise = new Promise<void>((resolve) => (done = resolve));
    expected = { promise, done };
  }

  /**
   * Ends when the list that `load` reads has landed or failed; at once when none is on its
   * way. The API answers one call at a time: what is not needed to show the fonts (the
   * duplicates, the problems) waits for this, so the fonts are not behind it in the queue.
   */
  function listed(): Promise<void> {
    return firstList ?? expected?.promise ?? Promise.resolve();
  }

  /** Stops listening to library changes. */
  async function stop(): Promise<void> {
    loadCame();
    const pending = unsubscribe;
    unsubscribe = undefined;
    (await pending?.catch(() => undefined))?.();
  }

  return {
    families,
    faces,
    failed,
    loaded,
    error,
    order,
    facesOf,
    load,
    stop,
    refresh,
    setOrder,
    holdRating,
    withHeldRatings,
    listed,
    expectLoad,
  };
});
