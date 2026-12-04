import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import type { FamilyOrder, LayoutPreset } from '../api/types';
import {
  cycleSort,
  defaultTable,
  moveColumn as moveIn,
  normalizeTable,
  orderOf,
  toggleColumn as toggleIn,
  type ColumnId,
  type TableConfig,
} from '../list/columns';
import { t } from '../i18n';
import { clampSetting, SIZE } from './preview';

/** The localStorage key of the saved view modes and table setups (a view preference). */
export const VIEWS_STORAGE_KEY = 'fm.views.v1';

/**
 * How a view shows its fonts: preview rows, the detail list (table), cards, a waterfall, or
 * the selected family in a body-text layout.
 */
export type ViewMode = 'list' | 'table' | 'grid' | 'waterfall' | 'layout';

export interface ViewState {
  mode: ViewMode;
  table: TableConfig;
  /** The layout preset the layout mode shows. */
  preset: LayoutPreset;
  /** The layout template file the layout mode shows (a preset's is its preset id). */
  layout: string;
}

/**
 * The view modes in the order of the toolbar's view switch, the 1–5 keys and the shortcut
 * sheet (E51.3): Lines · Wall · Table · Waterfall · Layout. A saved view keeps its mode by name,
 * so this order is free to change.
 */
export const VIEW_MODES: readonly ViewMode[] = ['list', 'grid', 'table', 'waterfall', 'layout'];

/** The layout presets, in the order of the picker. */
export const LAYOUT_PRESETS: readonly LayoutPreset[] = [
  'book',
  'columns',
  'magazine',
  'quote',
  'characters',
  'waterfall',
];

/**
 * What the picker and the command palette call each preset: getters, so a label read
 * later is in the language chosen then.
 */
export const PRESET_LABELS = Object.defineProperties(
  {} as Record<LayoutPreset, string>,
  Object.fromEntries(
    LAYOUT_PRESETS.map((p) => [p, { enumerable: true, get: () => t(`views.presets.${p}`) }]),
  ),
);

/** Whether `id` can name a layout template file (as `fm_core::layout::store` checks). */
const isLayoutId = (id: unknown): id is string =>
  typeof id === 'string' &&
  id.length > 0 &&
  id.length <= 64 &&
  !id.startsWith('.') &&
  !/[/\\:*?"<>|]/.test(id);

export function normalizeView(raw: unknown): ViewState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<
    Record<keyof ViewState, unknown>
  >;
  const preset = LAYOUT_PRESETS.includes(r.preset as LayoutPreset)
    ? (r.preset as LayoutPreset)
    : 'book';
  return {
    mode: VIEW_MODES.includes(r.mode as ViewMode) ? (r.mode as ViewMode) : 'list',
    table: normalizeTable(r.table),
    preset,
    layout: isLayoutId(r.layout) ? r.layout : preset,
  };
}

function readSaved(storage: Storage | undefined): Record<string, ViewState> {
  const views: Record<string, ViewState> = {};
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(VIEWS_STORAGE_KEY) ?? 'null');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [view, value] of Object.entries(parsed)) views[view] = normalizeView(value);
    }
  } catch {
    // A damaged entry falls back to the defaults.
  }
  return views;
}

/**
 * A new shuffle seed (E62.4): a random 32-bit number, never `previous`, so "Shuffle again"
 * always asks for another order.
 */
export function newSeed(previous?: number): number {
  const one = new Uint32Array(1);
  do {
    globalThis.crypto.getRandomValues(one);
  } while (one[0] === previous);
  return one[0]!;
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Per view: the view mode (list, table, grid, waterfall or layout), the layout shown and the
 * table's setup — column order, hidden columns, sort column and preview strip size. Saved per view as a view
 * preference, like the preview settings.
 */
export const useViewsStore = defineStore('views', () => {
  const storage = browserStorage();
  const views = ref<Record<string, ViewState>>(readSaved(storage));
  /**
   * The shuffle seed per view, for this session only (E62.4): never saved, so a restart
   * shuffles anew. A view with none uses `startSeed`, drawn once when the app starts.
   */
  const seeds = ref<Record<string, number>>({});
  const startSeed = newSeed();

  function stateOf(view: string): ViewState {
    return (
      views.value[view] ?? { mode: 'list', table: defaultTable(), preset: 'book', layout: 'book' }
    );
  }

  function put(view: string, state: ViewState): void {
    views.value = { ...views.value, [view]: state };
  }

  function updateTable(view: string, change: (t: TableConfig) => TableConfig): void {
    const s = stateOf(view);
    put(view, { ...s, table: normalizeTable(change(s.table)) });
  }

  const modeFor = (view: string): ViewMode => stateOf(view).mode;
  const tableFor = (view: string): TableConfig => stateOf(view).table;
  const presetFor = (view: string): LayoutPreset => stateOf(view).preset;
  const layoutFor = (view: string): string => stateOf(view).layout;

  /** The shuffle seed `view` asks with while shuffled (E62.4). */
  const seedFor = (view: string): number => seeds.value[view] ?? startSeed;
  /** `view` is in a shuffled order (E62.4). */
  const shuffledFor = (view: string): boolean => stateOf(view).table.shuffle;

  /** The API order of `view`, in every mode: the count line says it and offers to change it. */
  function orderFor(view: string): FamilyOrder | null {
    return orderOf(stateOf(view).table, seedFor(view));
  }

  /**
   * Shuffles `view` with a new seed (E62.4): choosing Shuffle, and "Shuffle again". The order
   * then stays until the user asks for another.
   */
  function shuffle(view: string): void {
    seeds.value = { ...seeds.value, [view]: newSeed(seedFor(view)) };
    updateTable(view, (t) => ({ ...t, sort: null, shuffle: true }));
  }

  function setMode(view: string, mode: ViewMode): void {
    put(view, { ...stateOf(view), mode });
  }

  /** Picks the layout preset; the selection and the shown family stay. */
  function setPreset(view: string, preset: LayoutPreset): void {
    put(view, { ...stateOf(view), preset, layout: preset });
  }

  /** Picks a layout template file by id (a preset's, or a copy); an invalid id is ignored. */
  function setLayout(view: string, id: string): void {
    if (!isLayoutId(id)) return;
    const preset = LAYOUT_PRESETS.find((p) => p === id) ?? stateOf(view).preset;
    put(view, { ...stateOf(view), preset, layout: id });
  }

  const sortBy = (view: string, id: ColumnId) => updateTable(view, (t) => cycleSort(t, id));
  /** Sorts by this column; `null`: the default order (best match, or A to Z). Ends Shuffle. */
  const setSort = (view: string, column: ColumnId | null, descending = false) =>
    updateTable(view, (t) => ({ ...t, sort: column && { column, descending }, shuffle: false }));
  const moveColumn = (view: string, id: ColumnId, to: number) =>
    updateTable(view, (t) => moveIn(t, id, to));
  const toggleColumn = (view: string, id: ColumnId) => updateTable(view, (t) => toggleIn(t, id));

  /** Sets the strip size (clamped to the preview size range); `null` follows the toolbar. */
  function setStripSize(view: string, px: number | null): void {
    updateTable(view, (t) => ({
      ...t,
      stripSizePx: px === null ? null : clampSetting(px, SIZE, SIZE.min),
    }));
  }

  /** Puts the columns back (order, visibility, sort); the strip size stays. */
  function resetColumns(view: string): void {
    updateTable(view, (t) => ({ ...defaultTable(), stripSizePx: t.stripSizePx }));
  }

  watch(views, (value) => {
    try {
      storage?.setItem(VIEWS_STORAGE_KEY, JSON.stringify(value));
    } catch {
      // Storage full or blocked: the setup still works for this session.
    }
  });

  return {
    views,
    modeFor,
    tableFor,
    presetFor,
    layoutFor,
    orderFor,
    seedFor,
    shuffledFor,
    shuffle,
    setMode,
    setPreset,
    setLayout,
    sortBy,
    setSort,
    moveColumn,
    toggleColumn,
    setStripSize,
    resetColumns,
  };
});
