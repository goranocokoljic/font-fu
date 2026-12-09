import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue';
import { COLLECTION_MIME, FONTS_MIME, leftWindow } from '../list/drag';
import { edgeScrollSpeed } from '../list/dragScroll';
import { useFontDragStore, type Point } from '../stores/fontDrag';

/** The longest frame a step counts: after a stall the list does not jump. */
const MAX_FRAME_MS = 50;

/**
 * Scrolls `area` by itself while fonts or a collection are dragged near its top or bottom
 * (E63.4), one step per animation frame (`list/dragScroll.ts`). Some webviews also scroll a
 * box near its edges during a drag, at a speed of their own: each step sets the position from
 * this loop's own count, so the two do not add up. As rows pass under a pointer that stands
 * still no `dragover` comes on every platform, so each step tells the row now under it.
 */
export function useDragScroll(area: Ref<HTMLElement | null>): void {
  const fonts = useFontDragStore();
  /** A collection is being dragged; a font drag is `fonts.active`. */
  let collection = false;
  let pointer: Point | null = null;
  /** What the pointer was over last. */
  let over: Element | null = null;
  /**
   * The element a step told of the drag and the webview has not entered: it gets no
   * `dragleave` of the webview's, so this sends it one.
   */
  let told: Element | null = null;
  /** True while a step sends its own events: they are not the webview's. */
  let telling = false;
  let frame = 0;
  let last: number | null = null;
  let at = 0;

  function stop(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    last = null;
  }

  function speed(el: HTMLElement): number {
    if (!pointer || !(collection || fonts.active)) return 0;
    const box = el.getBoundingClientRect();
    if (pointer.x < box.left || pointer.x > box.right) return 0;
    return edgeScrollSpeed(pointer.y, box.top, box.bottom);
  }

  function tick(now: number): void {
    frame = 0;
    const el = area.value;
    const v = el ? speed(el) : 0;
    if (!el || v === 0) return stop();
    const end = el.scrollHeight - el.clientHeight;
    if (last === null) at = el.scrollTop;
    else {
      at += (v * Math.min(now - last, MAX_FRAME_MS)) / 1000;
      at = Math.max(0, Math.min(at, end));
      el.scrollTop = at;
      tellRow(el);
    }
    if (v < 0 ? at <= 0 : at >= end) return stop();
    last = now;
    frame = requestAnimationFrame(tick);
  }

  /** A drag event of ours at the pointer; `to` is the element the pointer goes to. */
  function send(el: Element, type: 'dragover' | 'dragleave', to: Element | null = null): void {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData(collection ? COLLECTION_MIME : FONTS_MIME, '');
    telling = true;
    el.dispatchEvent(
      new DragEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: pointer?.x ?? 0,
        clientY: pointer?.y ?? 0,
        relatedTarget: to,
        dataTransfer,
      }),
    );
    telling = false;
  }

  /** The drag is no longer over the element a step told last: it is over `to`, or nowhere. */
  function untell(to: Element | null): void {
    const was = told;
    told = null;
    if (was && was !== to) send(was, 'dragleave', to);
  }

  /** Tells the element now under the pointer (and the one that was) that the drag is there. */
  function tellRow(el: HTMLElement): void {
    if (!pointer || typeof DragEvent === 'undefined' || typeof DataTransfer === 'undefined') return;
    const now = document.elementFromPoint(pointer.x, pointer.y);
    if (!now || !el.contains(now)) return;
    if (over && over !== now) send(over, 'dragleave', now);
    over = told = now;
    send(now, 'dragover');
  }

  function onMove(e: DragEvent): void {
    if (telling) return;
    if (e.type === 'drag' && e.clientX === 0 && e.clientY === 0) return;
    pointer = { x: e.clientX, y: e.clientY };
    if (e.type === 'dragover' && e.target instanceof Element) {
      over = e.target;
      untell(over);
    } else if (told) {
      // Not every webview sends a `dragover` for a move over what takes no drop.
      const now = document.elementFromPoint(pointer.x, pointer.y);
      if (!told.contains(now)) untell(now);
    }
    if (frame === 0 && last === null && area.value && speed(area.value) !== 0)
      frame = requestAnimationFrame(tick);
  }

  function onStart(e: DragEvent): void {
    collection = !!e.dataTransfer?.types.includes(COLLECTION_MIME);
  }

  function onLeave(e: DragEvent): void {
    if (telling || !leftWindow(e, window.innerWidth, window.innerHeight)) return;
    untell(null);
    pointer = null;
    over = null;
  }

  function onEnd(e?: Event): void {
    // A drop inside the told row is not a leave: the row still has to take it.
    untell(e?.type === 'drop' && e.target instanceof Element ? e.target : null);
    collection = false;
    pointer = null;
    over = null;
    stop();
  }

  // Esc ends a font drag before its `dragend`, which may not come (the list dropped the row).
  watch(
    () => fonts.active,
    (active) => {
      if (!active && !collection) onEnd();
    },
  );

  onMounted(() => {
    // The row's own `dragstart` has set what the drag carries by the time it gets here.
    document.addEventListener('dragstart', onStart);
    document.addEventListener('dragover', onMove, true);
    document.addEventListener('drag', onMove, true);
    document.addEventListener('dragleave', onLeave);
    document.addEventListener('drop', onEnd, true);
    document.addEventListener('dragend', onEnd, true);
  });
  onBeforeUnmount(() => {
    stop();
    document.removeEventListener('dragstart', onStart);
    document.removeEventListener('dragover', onMove, true);
    document.removeEventListener('drag', onMove, true);
    document.removeEventListener('dragleave', onLeave);
    document.removeEventListener('drop', onEnd, true);
    document.removeEventListener('dragend', onEnd, true);
  });
}
