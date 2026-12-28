// A virtualized list that pages through the API asks for the rows in view once the
// scroll has rested, so the pages it only passed are never asked for. A move by a key
// or a click does not go through here: it asks for its page at once.
import { watch } from 'vue';
import type { RowRange } from './virtual';

/** How long the range must stay the same before its pages are asked for, in ms. */
export const RANGE_REST_MS = 120;

/**
 * Calls `ask` with the range once it stayed the same for `RANGE_REST_MS`. A new
 * `generation` (the list dropped its pages) asks again, also for the same range.
 */
export function useRangeRest(
  range: () => RowRange,
  generation: () => number,
  ask: (range: RowRange) => void,
): void {
  watch(
    [() => range().start, () => range().end, generation],
    ([start, end], _before, onCleanup) => {
      if (end <= start) return;
      const timer = setTimeout(() => ask({ start, end }), RANGE_REST_MS);
      // Runs before the next change and when the view goes.
      onCleanup(() => clearTimeout(timer));
    },
    // A view that opens again on a known list may miss the page of its first rows.
    { immediate: true },
  );
}
