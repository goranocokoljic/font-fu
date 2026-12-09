import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClient, type FmClient } from '../api/client';
import { createMockClient } from '../api/mock';
import { sameTarget, useFontDragStore, type DragTagSource } from './fontDrag';

let client: FmClient;

/** A `dragstart` at (x, y) whose drag image the test can see. */
function dragStart(x = 40, y = 50) {
  const setDragImage = vi.fn();
  const e = { clientX: x, clientY: y, dataTransfer: { setDragImage } } as unknown as DragEvent;
  return { e, setDragImage };
}

/** What the tag shows for the row the drag started on. */
function card(): DragTagSource {
  return { name: 'Fraunces Italic', face: 1 };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  setActivePinia(createPinia());
  client = createMockClient({ faceTags: { 1: ['Display'] } });
  setClient(client);
});
afterEach(() => {
  useFontDragStore().end();
  setClient(undefined);
  document.body.replaceChildren();
});

describe('a font drag', () => {
  it('fades the dragged rows, hides the webview image and follows the pointer', () => {
    const drag = useFontDragStore();
    const { e, setDragImage } = dragStart();
    drag.start(e, ['face:1', 'face:2'], card());
    expect(drag.active).toBe(true);
    expect(drag.isOrigin('face:1')).toBe(true);
    expect(drag.isOrigin('face:3')).toBe(false);
    expect(drag.count).toBe(2);
    expect(setDragImage).toHaveBeenCalledTimes(1);
    expect((setDragImage.mock.calls[0]![0] as HTMLImageElement).width).toBe(1);
    // The tag is given the row's name and face; nothing of the element is copied.
    expect(drag.source).toEqual({ name: 'Fraunces Italic', face: 1 });
    document.dispatchEvent(new MouseEvent('dragover', { clientX: 200, clientY: 120 }));
    expect(drag.pointer).toEqual({ x: 200, y: 120 });
    // `drag` on the source moves it too; one at (0, 0) carries no position.
    document.dispatchEvent(new MouseEvent('drag', { clientX: 260, clientY: 140 }));
    expect(drag.pointer).toEqual({ x: 260, y: 140 });
    document.dispatchEvent(new MouseEvent('drag', { clientX: 0, clientY: 0 }));
    expect(drag.pointer).toEqual({ x: 260, y: 140 });
  });

  it('asks fm-api for every target count and shows a target its own', async () => {
    const spy = vi.spyOn(client, 'dropCounts');
    const made = await client.createCollection({
      name: 'Editorial',
      parent: null,
      rules: null,
      ruleGroup: null,
      color: null,
    });
    await client.addToCollection({ collection: made.id, faces: [1], families: [] });
    const display = (await client.listTags()).find((t) => t.name === 'Display')!.id;
    const drag = useFontDragStore();
    drag.start(dragStart().e, ['face:1', 'face:6'], card());
    await settle();
    expect(spy).toHaveBeenCalledWith({ faces: [1, 6], families: [] });
    const collection = { kind: 'collection' as const, id: made.id };
    // Face 1 is in it already: 1 → 2. Face 1 carries Display: 1 → 2.
    expect(drag.countOf(collection)).toEqual({ before: 1, after: 2 });
    expect(drag.countOf({ kind: 'tag', id: display })).toEqual({ before: 1, after: 2 });
    expect(drag.countOf({ kind: 'studio' })).toBeNull();

    expect(drag.isTarget(collection)).toBe(false);
    drag.enter(collection);
    expect(drag.isTarget(collection)).toBe(true);
    expect(drag.isTarget({ kind: 'tag', id: display })).toBe(false);
    drag.leave({ kind: 'tag', id: display });
    expect(drag.isTarget(collection)).toBe(true);
    drag.leave(collection);
    expect(drag.isTarget(collection)).toBe(false);
  });

  it('takes a drop only where it adds something, once fm-api has answered (E63.3)', async () => {
    const made = await client.createCollection({ name: 'Editorial' });
    await client.addToCollection({ collection: made.id, faces: [1], families: [] });
    const display = (await client.listTags()).find((t) => t.name === 'Display')!.id;
    const collection = { kind: 'collection' as const, id: made.id };
    const tag = { kind: 'tag' as const, id: display };
    const smart = { kind: 'smart' as const, id: made.id };
    const drag = useFontDragStore();
    // Face 1 is in the collection and carries the tag: nothing to add.
    drag.start(dragStart().e, ['face:1'], card());
    drag.enter(collection, 'Editorial');
    expect(drag.targetName).toBe('Editorial');
    // Not answered yet: the drop is taken, except on a smart collection.
    expect(drag.accepts(collection)).toBe(true);
    expect(drag.isTarget(collection)).toBe(true);
    expect(drag.accepts(smart)).toBe(false);
    await settle();
    expect(drag.accepts(collection)).toBe(false);
    expect(drag.isTarget(collection)).toBe(false);
    expect(drag.accepts(tag)).toBe(false);
    expect(drag.accepts({ kind: 'studio' })).toBe(true);
    // A smart collection has no counts, not even those of a tag with its id.
    expect(drag.countOf({ kind: 'smart', id: display })).toBeNull();
    // A face that is in neither: both take it.
    drag.start(dragStart().e, ['face:1', 'face:6'], card());
    await settle();
    expect(drag.accepts(collection)).toBe(true);
    expect(drag.accepts(tag)).toBe(true);
    // With no drag of this window (another window's), the target is not judged.
    drag.end();
    expect(drag.accepts(collection)).toBe(true);
  });

  it('drops a late answer that belongs to an ended drag', async () => {
    let answer!: (v: Awaited<ReturnType<FmClient['dropCounts']>>) => void;
    vi.spyOn(client, 'dropCounts').mockReturnValue(new Promise((r) => (answer = r)));
    const drag = useFontDragStore();
    drag.start(dragStart().e, ['face:1'], card());
    drag.end();
    answer({ faces: [1], collections: [{ collection: 1, before: 0, after: 1 }], tags: [] });
    await settle();
    expect(drag.counts).toBeNull();
  });

  it('lands a drop: the tag flies to the target and the drag ends', () => {
    const drag = useFontDragStore();
    drag.start(dragStart().e, ['face:1'], card());
    const row = document.createElement('li');
    row.getBoundingClientRect = () => ({ left: 0, top: 300, width: 200, height: 30 }) as DOMRect;
    const drop = { clientX: 60, clientY: 310 } as DragEvent;
    expect(drag.land(row, drop)).toBe(true);
    expect(drag.active).toBe(false);
    expect(drag.isOrigin('face:1')).toBe(false);
    expect(drag.flight?.from).toEqual({ x: 60, y: 310 });
    expect(drag.flight?.to.top).toBe(300);
    expect(drag.flight?.source).toEqual({ name: 'Fraunces Italic', face: 1 });
    drag.landed();
    expect(drag.flight).toBeNull();
  });

  it('Esc cancels: the drag ends and its drop drops nothing', () => {
    const drag = useFontDragStore();
    drag.start(dragStart().e, ['face:1'], card());
    const esc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(drag.active).toBe(false);
    expect(drag.isOrigin('face:1')).toBe(false);
    expect(drag.land(document.body, { clientX: 0, clientY: 0 } as DragEvent)).toBe(false);
    expect(drag.flight).toBeNull();
    // The next drag drops again.
    drag.start(dragStart().e, ['face:1'], card());
    expect(drag.land(document.body, { clientX: 0, clientY: 0 } as DragEvent)).toBe(true);
  });

  it('a key other than Esc, or Esc with no drag, is left alone', () => {
    const drag = useFontDragStore();
    const idle = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(idle);
    expect(idle.defaultPrevented).toBe(false);
    drag.start(dragStart().e, ['face:1'], card());
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(drag.active).toBe(true);
  });

  it('ends on dragend and on a pointer move with no button down', () => {
    const drag = useFontDragStore();
    drag.start(dragStart().e, ['face:1'], card());
    document.dispatchEvent(new Event('dragend'));
    expect(drag.active).toBe(false);
    drag.start(dragStart().e, ['face:1'], card());
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1 }));
    expect(drag.active).toBe(true);
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 0 }));
    expect(drag.active).toBe(false);
  });

  it('a drag with no tag source shows no tag and lands without a flight', () => {
    const drag = useFontDragStore();
    drag.start(dragStart().e, ['face:1'], null);
    expect(drag.active).toBe(true);
    expect(drag.source).toBeNull();
    expect(drag.land(document.body, { clientX: 5, clientY: 5 } as DragEvent)).toBe(true);
    expect(drag.flight).toBeNull();
  });

  it('a drop of a drag that started elsewhere lands without a flight', () => {
    const drag = useFontDragStore();
    expect(drag.land(document.body, { clientX: 0, clientY: 0 } as DragEvent)).toBe(true);
    expect(drag.flight).toBeNull();
  });

  it('hides the tag while the pointer is outside the window', () => {
    const drag = useFontDragStore();
    drag.start(dragStart().e, ['face:1'], card());
    const out = new MouseEvent('dragleave', { clientX: -1, clientY: 10 });
    document.dispatchEvent(out);
    expect(drag.pointer).toBeNull();
    expect(drag.active).toBe(true);
  });
});

describe('sameTarget', () => {
  it('matches kind and id', () => {
    expect(sameTarget({ kind: 'studio' }, { kind: 'studio' })).toBe(true);
    expect(sameTarget({ kind: 'tag', id: 1 }, { kind: 'tag', id: 1 })).toBe(true);
    expect(sameTarget({ kind: 'tag', id: 1 }, { kind: 'collection', id: 1 })).toBe(false);
    expect(sameTarget({ kind: 'tag', id: 1 }, { kind: 'tag', id: 2 })).toBe(false);
    expect(sameTarget(null, { kind: 'studio' })).toBe(false);
  });
});
