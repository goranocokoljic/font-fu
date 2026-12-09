import { onBeforeUnmount, onMounted, type Ref } from 'vue';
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

  /** Tells the element now under the pointer (and the one that was) that the drag is there. */
  function tellRow(el: HTMLElement): void {
    if (!pointer || typeof DragEvent === 'undefined' || typeof DataTransfer === 'undefined') return;
    const now = document.elementFromPoint(pointer.x, pointer.y);
    if (!now || !el.contains(now)) return;
    const dataTransfer = new DataTransfer();
    dataTransfer.setData(collection ? COLLECTION_MIME : FONTS_MIME, '');
    const init: DragEventInit = {
      bubbles: true,
      cancelable: true,
      clientX: pointer.x,
      clientY: pointer.y,
      dataTransfer,
    };
    const was = over;
    over = now;
    if (was && was !== now)
      was.dispatchEvent(new DragEvent('dragleave', { ...init, relatedTarget: now }));
    now.dispatchEvent(new DragEvent('dragover', init));
  }

  function onMove(e: DragEvent): void {
    if (e.type === 'drag' && e.clientX === 0 && e.clientY === 0) return;
    pointer = { x: e.clientX, y: e.clientY };
    if (e.type === 'dragover' && e.target instanceof Element) over = e.target;
    // `last` is set while a step runs (the step's own `dragover` comes here): it goes on itself.
    if (frame === 0 && last === null && area.value && speed(area.value) !== 0)
      frame = requestAnimationFrame(tick);
  }

  function onStart(e: DragEvent): void {
    collection = !!e.dataTransfer?.types.includes(COLLECTION_MIME);
  }

  function onLeave(e: DragEvent): void {
    if (leftWindow(e, window.innerWidth, window.innerHeight)) pointer = null;
  }

  function onEnd(): void {
    collection = false;
    pointer = null;
    over = null;
    stop();
  }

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
