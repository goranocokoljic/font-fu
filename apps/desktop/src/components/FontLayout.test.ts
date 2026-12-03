import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClient } from '../api/client';
import {
  MOCK_LAYOUT_BOUNDS,
  MOCK_LAYOUT_PRESETS,
  MOCK_WATERFALL_SIZES_PT,
  createMockClient,
  mockClampLayout,
  mockFaces,
} from '../api/mock';
import type { Layout, LayoutBounds, LayoutPreset } from '../api/types';
import { useCommandsStore } from '../stores/commands';
import { useTextLayoutsStore } from '../stores/textLayouts';
import { FaceLoader, setFaceLoader, type FontFaceSetLike } from '../preview/faceLoader';
import FontLayout from './FontLayout.vue';
import LayoutBlock from './LayoutBlock.vue';

class FakeFace {
  constructor(
    readonly family: string,
    readonly source: string,
  ) {}
  load() {
    return Promise.resolve(this);
  }
}

class FakeSet implements FontFaceSetLike<FakeFace> {
  readonly faces = new Set<FakeFace>();
  add(f: FakeFace) {
    this.faces.add(f);
  }
  delete(f: FakeFace) {
    return this.faces.delete(f);
  }
}

let fonts: FakeSet;
let loader: FaceLoader<FakeFace>;

beforeEach(() => {
  setActivePinia(createPinia());
  fonts = new FakeSet();
  loader = new FaceLoader<FakeFace>({
    fonts,
    create: (family, source) => new FakeFace(family, source),
    url: (face) => `fmfont://localhost/${face}`,
    maxIdle: 0,
  });
  setFaceLoader(loader);
});

afterEach(() => {
  setFaceLoader(undefined);
  setClient(undefined);
});

const inter = mockFaces[0]!.face;
const mono = mockFaces[1]!.face;
const preset = (p: LayoutPreset): Layout => MOCK_LAYOUT_PRESETS.find((l) => l.preset === p)!;

async function show(p: LayoutPreset, face = inter) {
  const w = mount(FontLayout, { props: { layout: preset(p), face }, attachTo: document.body });
  await flushPromises();
  return w;
}

const blocks = (w: Awaited<ReturnType<typeof show>>) => w.findAll('[data-testid="layout-block"]');
const style = (w: Awaited<ReturnType<typeof show>>, i: number) =>
  (blocks(w)[i]!.element as HTMLElement).style;

describe('FontLayout', () => {
  it('sets every block as live text in the face from the face loader, not an image', async () => {
    const w = await show('book');
    expect(w.attributes('data-state')).toBe('ready');
    expect(loader.inUse).toBe(1);
    expect([...fonts.faces].map((f) => f.source)).toEqual([
      `url("fmfont://localhost/${inter.id}")`,
    ]);
    for (let i = 0; i < blocks(w).length; i++)
      expect(style(w, i).fontFamily).toContain(`fm-face-${inter.id}`);
    expect(w.find('img').exists()).toBe(false);
    expect(w.find('canvas').exists()).toBe(false);
    expect(w.text()).toContain(inter.familyName);
    w.unmount();
    expect(loader.inUse).toBe(0);
  });

  it('Book: a centered heading and justified paragraphs with a first-line indent', async () => {
    const w = await show('book');
    expect(blocks(w)).toHaveLength(2);
    expect(style(w, 0).textAlign).toBe('center');
    expect(style(w, 0).fontSize).toBe('24pt');
    expect(style(w, 1).textAlign).toBe('justify');
    const paragraphs = blocks(w)[1]!.findAll('p');
    expect(paragraphs.length).toBeGreaterThan(1);
    expect((paragraphs[0]!.element as HTMLElement).style.textIndent).toBe('1.5em');
  });

  it('Columns: body text flows into 2–3 balanced columns', async () => {
    const w = await show('columns');
    const body = blocks(w)[1]!;
    const columns = Number(body.attributes('data-columns'));
    expect(columns).toBeGreaterThanOrEqual(2);
    expect(columns).toBeLessThanOrEqual(3);
    expect((body.element as HTMLElement).style.columnCount).toBe(String(columns));
    expect(body.findAll('p').length).toBeGreaterThan(1);
    // The heading spans one column.
    expect(style(w, 0).columnCount).toBe('');
  });

  it('Magazine: a large tight headline, a standfirst and two-column body text', async () => {
    const w = await show('magazine');
    expect(blocks(w)).toHaveLength(3);
    expect(style(w, 0).fontSize).toBe('48pt');
    expect(style(w, 0).letterSpacing).toBe('-0.02em');
    expect(style(w, 1).fontSize).toBe('16pt');
    expect(style(w, 2).columnCount).toBe('2');
  });

  it('Quote: a large centered quote and a tracked attribution', async () => {
    const w = await show('quote');
    expect(blocks(w)).toHaveLength(2);
    expect(style(w, 0).fontSize).toBe('36pt');
    expect(style(w, 0).textAlign).toBe('center');
    expect(style(w, 1).letterSpacing).toBe('0.1em');
    expect(blocks(w)[1]!.text()).toBe('Matthew Carter');
  });

  it('Characters: the upper case, lower case and figures as separate blocks', async () => {
    const w = await show('characters');
    expect(blocks(w).map((b) => b.text())).toEqual([
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
      'abcdefghijklmnopqrstuvwxyz',
      '0123456789 &@#%?!',
    ]);
    expect((blocks(w)[0]!.find('p').element as HTMLElement).style.marginBottom).toBe('12pt');
  });

  it('Waterfall: the same text at 6–8 falling sizes, each clipped to one line', async () => {
    const w = await show('waterfall');
    const sizes = blocks(w).map((b) => Number(b.attributes('data-size')));
    expect(sizes.length).toBeGreaterThanOrEqual(6);
    expect(sizes.length).toBeLessThanOrEqual(8);
    expect(sizes).toEqual(MOCK_WATERFALL_SIZES_PT);
    expect(new Set(blocks(w).map((b) => b.text())).size).toBe(1);
    for (let i = 0; i < sizes.length; i++) expect(style(w, i).fontSize).toBe(`${sizes[i]}pt`);
  });

  it('sets a block with a face of its own in that face, loaded once; the others keep the panel face', async () => {
    const w = mount(FontLayout, {
      props: { layout: preset('book'), face: inter, blockFaces: [mono, null] },
      attachTo: document.body,
    });
    await flushPromises();
    expect(style(w, 0).fontFamily).toContain(`fm-face-${mono.id}`);
    expect(style(w, 1).fontFamily).toContain(`fm-face-${inter.id}`);
    expect(loader.inUse).toBe(2);
    expect([...fonts.faces].map((f) => f.source).sort()).toEqual(
      [`url("fmfont://localhost/${inter.id}")`, `url("fmfont://localhost/${mono.id}")`].sort(),
    );
    // Two blocks in the same face hold it once; dropping both releases it.
    await w.setProps({ blockFaces: [mono, mono] });
    expect(loader.inUse).toBe(2);
    await w.setProps({ blockFaces: [] });
    expect(style(w, 0).fontFamily).toContain(`fm-face-${inter.id}`);
    expect(loader.inUse).toBe(1);
    await w.setProps({ blockFaces: [null, mono] });
    w.unmount();
    expect(loader.inUse).toBe(0);
  });

  it('puts the block-tools slot beside each block, with its index and label', async () => {
    const w = mount(FontLayout, {
      props: { layout: preset('book'), face: inter },
      slots: {
        'block-tools': `<template #block-tools="{ index, label }"><span class="tool">{{ index }}:{{ label }}</span></template>`,
      },
      attachTo: document.body,
    });
    await flushPromises();
    expect(w.findAll('.tool').map((t) => t.text())).toEqual(['0:Block 1', '1:Block 2']);
    expect(w.find('.page').classes()).toContain('with-tools');
    const plain = await show('book');
    expect(plain.find('.page').classes()).not.toContain('with-tools');
    expect(plain.find('.tools').exists()).toBe(false);
  });

  it('a clip block hides overflow on one line; a wrap block wraps', async () => {
    const w = await show('waterfall');
    const clip = blocks(w)[0]!;
    expect(clip.attributes('data-overflow')).toBe('clip');
    expect(clip.classes()).toContain('clip');
    const book = await show('book');
    const wrap = blocks(book)[1]!;
    expect(wrap.attributes('data-overflow')).toBe('wrap');
    expect(wrap.classes()).not.toContain('clip');
  });

  it('switching the preset keeps the face loaded; a new face swaps it', async () => {
    const w = await show('book');
    await w.setProps({ layout: preset('waterfall') });
    await flushPromises();
    expect(loader.inUse).toBe(1);
    expect(w.attributes('data-preset')).toBe('waterfall');
    expect(style(w, 0).fontFamily).toContain(`fm-face-${inter.id}`);
    await w.setProps({ face: mono });
    await flushPromises();
    expect(loader.inUse).toBe(1);
    expect(style(w, 0).fontFamily).toContain(`fm-face-${mono.id}`);
  });

  it('an editable block opens its text in the same face and hands back the edit', async () => {
    const w = mount(FontLayout, {
      props: { layout: preset('quote'), face: inter, editable: true },
      attachTo: document.body,
    });
    await flushPromises();
    const second = blocks(w)[1]!;
    expect(second.attributes('aria-label')).toBe('Block 2');
    await second.trigger('dblclick');
    const box = w.find('[data-testid="layout-block-editor"]');
    expect(box.attributes('aria-label')).toBe('Block 2 text');
    expect((box.element as HTMLElement).style.fontFamily).toContain(`fm-face-${inter.id}`);
    expect(document.activeElement).toBe(box.element);
    await box.setValue('Someone else');
    await box.trigger('blur');
    expect(w.emitted('edit-text')).toEqual([[1, 'Someone else']]);

    // Escape drops the edit; an unchanged text emits nothing.
    await blocks(w)[0]!.trigger('keydown', { key: 'Enter' });
    const again = w.find('[data-testid="layout-block-editor"]');
    await again.setValue('Not kept');
    await again.trigger('keydown', { key: 'Escape' });
    expect(w.find('[data-testid="layout-block-editor"]').exists()).toBe(false);
    expect(w.emitted('edit-text')).toHaveLength(1);
    w.unmount();
  });

  it('a block that is not editable never opens a text box', async () => {
    const w = await show('book');
    await blocks(w)[0]!.trigger('dblclick');
    expect(w.find('[data-testid="layout-block-editor"]').exists()).toBe(false);
    expect(blocks(w)[0]!.attributes('tabindex')).toBeUndefined();
  });

  it('asks for a font when nothing is selected', async () => {
    const w = mount(FontLayout, { props: { layout: preset('book'), face: null } });
    expect(w.text()).toContain('Select a font');
    expect(loader.inUse).toBe(0);
  });
});

describe('FontLayout block settings (E12.3, E60.9)', () => {
  /**
   * The store and the component on a client whose core may have its own, narrower bounds,
   * so a test proves the settings use the bounds the core hands out and not ranges of their own.
   */
  async function editor(bounds: LayoutBounds = MOCK_LAYOUT_BOUNDS) {
    setActivePinia(createPinia());
    const client = createMockClient();
    client.layoutBounds = async () => structuredClone(bounds);
    client.clampLayout = async (l) => mockClampLayout(l, bounds);
    setClient(client);
    const store = useTextLayoutsStore();
    await store.open('magazine');
    await store.loadBounds();
    const w = mount(FontLayout, {
      props: {
        layout: store.draft,
        face: inter,
        editable: true,
        bounds: store.bounds,
        setProps: store.setBlockProps,
        saved: store.saved?.layout ?? null,
      },
      attachTo: document.body,
    });
    await flushPromises();
    return { w, store };
  }

  type W = Awaited<ReturnType<typeof editor>>['w'];
  const chips = (w: W) => w.findAll('[data-testid="block-size-badge"]');
  /** The open settings: a popover in <body>, never inside the page. */
  const dialog = () => document.body.querySelector<HTMLElement>('[data-testid="block-properties"]');
  const row = (field: string) => dialog()!.querySelector<HTMLElement>(`[data-field="${field}"]`)!;
  const numberInput = (field: string) => row(field).querySelector<HTMLInputElement>('input.in')!;
  const slider = (field: string) =>
    row(field).querySelector<HTMLInputElement>('input[type="range"]')!;

  async function open(w: W, i: number) {
    await chips(w)[i]!.trigger('click');
    await flushPromises();
    expect(dialog()).not.toBeNull();
  }

  /** Types `value` in a number field and commits it, or presses a segment. */
  async function setField(field: string, value: string) {
    const input = row(field).querySelector<HTMLInputElement>('input.in');
    if (input) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('change'));
    } else {
      row(field).querySelector<HTMLButtonElement>(`button[data-value="${value}"]`)!.click();
    }
    await flushPromises();
    return input;
  }

  it("puts a size chip at each block's start that opens that block's settings in a popover", async () => {
    const { w, store } = await editor();
    expect(chips(w)).toHaveLength(store.draft!.blocks.length);
    expect(chips(w)[0]!.text()).toBe(`${store.draft!.blocks[0]!.sizePt} pt`);
    // The chip is before the block in the row: at its start.
    const first = w.findAll('.row')[0]!.element;
    expect(first.firstElementChild!.contains(chips(w)[0]!.element)).toBe(true);
    await open(w, 1);
    expect(dialog()!.getAttribute('aria-label')).toBe('Block 2 properties');
    expect(chips(w)[1]!.attributes('aria-expanded')).toBe('true');
    // A layer of its own: opening it puts nothing into the page, so no text moves.
    expect(dialog()!.closest('.ui-popover')).not.toBeNull();
    expect(w.get('[data-testid="layout-page"]').element.contains(dialog())).toBe(false);
    w.unmount();
  });

  it('is built as board 19: a title, Reset, three groups; sliders with a field and unit, segments', async () => {
    const { w } = await editor();
    await open(w, 1);
    const d = dialog()!;
    expect(d.querySelector('.title')!.textContent).toBe('Block 2');
    expect(d.querySelector('[data-testid="block-reset"]')!.textContent!.trim()).toBe('Reset');
    expect([...d.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'Size and spacing',
      'Paragraph',
      'Layout',
    ]);
    const groups = [...d.querySelectorAll('section')].map((s) =>
      [...s.querySelectorAll<HTMLElement>('[data-field]')].map((r) => r.dataset.field),
    );
    expect(groups).toEqual([
      ['sizePt', 'lineHeight', 'tracking'],
      ['paragraphSpacingPt', 'firstLineIndentEm'],
      ['columns', 'align', 'overflow'],
    ]);
    for (const field of ['sizePt', 'lineHeight', 'tracking', 'paragraphSpacingPt']) {
      const r = row(field);
      expect(r.querySelector('input[type="range"]')).not.toBeNull();
      // The field at the row's end, its unit after it; the field is named by its label.
      const input = numberInput(field);
      expect(r.querySelector(`label[for="${input.id}"]`)!.textContent).not.toBe('');
      expect(r.lastElementChild!.classList.contains('unit')).toBe(true);
    }
    expect(row('sizePt').querySelector('.unit')!.textContent).toBe('pt');
    expect(row('tracking').querySelector('.unit')!.textContent).toBe('‰');
    for (const field of ['columns', 'align', 'overflow']) {
      expect(row(field).querySelector('.segmented[role="group"]')).not.toBeNull();
    }
    expect(
      [...row('overflow').querySelectorAll('button')].map((b) => b.textContent!.trim()),
    ).toEqual(['Wrap', 'Cut off']);
    w.unmount();
  });

  it('sets every property through the core and the block and the chip show it at once', async () => {
    const { w, store } = await editor();
    await open(w, 2);
    await setField('sizePt', '30');
    await setField('lineHeight', '1.6');
    await setField('tracking', '40');
    await setField('paragraphSpacingPt', '9');
    await setField('firstLineIndentEm', '2');
    await setField('columns', '3');
    await setField('align', 'end');
    await setField('overflow', 'clip');
    expect(store.draft!.blocks[2]).toMatchObject({
      sizePt: 30,
      lineHeight: 1.6,
      tracking: 40,
      paragraphSpacingPt: 9,
      firstLineIndentEm: 2,
      columns: 3,
      align: 'end',
      overflow: 'clip',
    });
    const block = w.findAll('[data-testid="layout-block"]')[2]!;
    const st = (block.element as HTMLElement).style;
    expect(st.fontSize).toBe('30pt');
    expect(st.lineHeight).toBe('1.6');
    expect(st.letterSpacing).toBe('0.04em');
    expect(st.textAlign).toBe('end');
    expect(st.columnCount).toBe('3');
    expect(block.attributes('data-overflow')).toBe('clip');
    const p = (block.find('p').element as HTMLElement).style;
    expect(p.marginBottom).toBe('9pt');
    expect(p.textIndent).toBe('2em');
    expect(chips(w)[2]!.text()).toBe('30 pt');
    // The segments and the slider show what the block has now.
    expect(row('columns').querySelector('[aria-pressed="true"]')!.getAttribute('data-value')).toBe(
      '3',
    );
    expect(slider('sizePt').value).toBe('30');
    // A slider step goes through the core too.
    const s = slider('sizePt');
    s.value = '40';
    s.dispatchEvent(new Event('input'));
    await flushPromises();
    expect(store.draft!.blocks[2]!.sizePt).toBe(40);
    expect(numberInput('sizePt').value).toBe('40');
    w.unmount();
  });

  it('takes its limits and steps from the core and shows the value the core answered', async () => {
    const narrow: LayoutBounds = {
      ...MOCK_LAYOUT_BOUNDS,
      sizePt: { min: 10, max: 72, default: 16, step: 2, perPx: 1 },
      columns: { min: 1, max: 2 },
    };
    const { w, store } = await editor(narrow);
    await open(w, 0);
    expect(slider('sizePt')).toMatchObject({ min: '10', max: '72', step: '2' });
    expect(
      [...row('columns').querySelectorAll('button')].map((b) => b.textContent!.trim()),
    ).toEqual(['1', '2']);
    const field = (await setField('sizePt', '500'))!;
    expect(store.draft!.blocks[0]!.sizePt).toBe(72);
    expect(field.value).toBe('72');
    // Again past the edge: the block stays at the edge and the field shows it, not "900".
    expect((await setField('sizePt', '900'))!.value).toBe('72');
    expect((await setField('sizePt', '1'))!.value).toBe('10');
    expect((await setField('sizePt', ''))!.value).toBe('16');
    w.unmount();
  });

  it('a change affects only the edited block', async () => {
    const { w, store } = await editor();
    const others = JSON.parse(JSON.stringify(store.draft!.blocks.filter((_, i) => i !== 1)));
    await open(w, 1);
    await setField('sizePt', '44');
    await setField('align', 'justify');
    await setField('columns', '2');
    expect(store.draft!.blocks[1]).toMatchObject({ sizePt: 44, align: 'justify', columns: 2 });
    expect(store.draft!.blocks.filter((_, i) => i !== 1)).toEqual(others);
    const sizes = w.findAll('[data-testid="layout-block"]').map((b) => b.attributes('data-size'));
    expect(sizes[1]).toBe('44');
    expect(sizes.filter((_, i) => i !== 1)).toEqual(
      others.map((b: { sizePt: number }) => String(b.sizePt)),
    );
    w.unmount();
  });

  it('Reset puts the block back to how the layout was last saved', async () => {
    const { w, store } = await editor();
    const saved = JSON.parse(JSON.stringify(store.saved!.layout.blocks[1]!));
    await open(w, 1);
    await setField('sizePt', '44');
    await setField('columns', '2');
    await setField('overflow', 'clip');
    expect(store.draft!.blocks[1]).toMatchObject({ sizePt: 44, columns: 2, overflow: 'clip' });
    dialog()!.querySelector<HTMLButtonElement>('[data-testid="block-reset"]')!.click();
    await flushPromises();
    expect(store.draft!.blocks[1]).toEqual(saved);
    expect(numberInput('sizePt').value).toBe(String(saved.sizePt));
    w.unmount();
  });

  it('focuses its first field; Escape, a press outside or the chip again closes it and focuses the chip', async () => {
    const { w } = await editor();
    await open(w, 0);
    expect(document.activeElement).toBe(numberInput('sizePt'));
    dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(chips(w)[0]!.element);

    await open(w, 0);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await flushPromises();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(chips(w)[0]!.element);

    await open(w, 0);
    await chips(w)[0]!.trigger('click');
    await flushPromises();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(chips(w)[0]!.element);
    w.unmount();
  });

  it('one popover at a time: another chip moves it to its block', async () => {
    const { w } = await editor();
    await open(w, 0);
    await open(w, 2);
    expect(document.body.querySelectorAll('[data-testid="block-properties"]')).toHaveLength(1);
    expect(dialog()!.getAttribute('aria-label')).toBe('Block 3 properties');
    expect(chips(w).map((c) => c.attributes('aria-expanded'))).toEqual(
      chips(w).map((_, i) => String(i === 2)),
    );
    w.unmount();
  });

  it('the chip shows the live size while its block is dragged or pinched (E60.9)', async () => {
    const { w, store } = await editor();
    const block = w.findAllComponents(LayoutBlock)[1]!;
    block.vm.$emit('live', 52.04);
    await flushPromises();
    expect(chips(w)[1]!.text()).toBe('52 pt');
    block.vm.$emit('live', null);
    await flushPromises();
    expect(chips(w)[1]!.text()).toBe(`${store.draft!.blocks[1]!.sizePt} pt`);
    w.unmount();
  });

  it('shows no chip without the core bounds', async () => {
    const w = await show('book');
    expect(w.find('[data-testid="block-size-badge"]').exists()).toBe(false);
    w.unmount();
  });

  describe('width (E12.4, E60.8)', () => {
    async function locking(extra: Record<string, unknown> = {}) {
      setActivePinia(createPinia());
      setClient(createMockClient());
      const store = useTextLayoutsStore();
      await store.open('book');
      const w = mount(FontLayout, {
        props: {
          layout: store.draft,
          face: inter,
          width: 500,
          setWidthLock: store.setWidthLock,
          ...extra,
        },
        attachTo: document.body,
      });
      await flushPromises();
      return { w, store };
    }
    type W = Awaited<ReturnType<typeof locking>>['w'];
    const lock = (w: W) => w.get('[data-testid="layout-width-lock"]');
    const page = (w: W) => w.get('[data-testid="layout-page"]').element as HTMLElement;

    it('in the Studio is a labelled toggle button that sets the text at the locked width', async () => {
      const { w, store } = await locking({ bare: true });
      expect(lock(w).element.tagName).toBe('BUTTON');
      expect(lock(w).attributes('aria-label')).toBe('Lock width');
      expect(lock(w).attributes('aria-pressed')).toBe('true');
      expect(page(w).classList.contains('locked')).toBe(true);
      expect(page(w).style.getPropertyValue('--fm-layout-width')).toBe('500px');
      await lock(w).trigger('click');
      await flushPromises();
      expect(store.draft!.widthLocked).toBe(false);
      w.unmount();
    });

    it('has no width button outside the Studio: the Layout pane has its Width control', async () => {
      const { w } = await locking();
      expect(w.find('[data-testid="layout-width-lock"]').exists()).toBe(false);
      w.unmount();
    });

    it('the palette has Fit and Fixed; Fixed returns to the width the layout kept', async () => {
      const { w, store } = await locking();
      const commands = useCommandsStore();
      const ids = commands.actions.map((a) => a.id);
      expect(ids).toContain('view.layoutWidthFit');
      expect(ids).toContain('view.layoutWidthFixed');
      expect(ids).not.toContain('view.layoutWidthLock');
      await store.setWidthLock(true, 640);
      await w.setProps({ layout: store.draft });
      expect(commands.run('view.layoutWidthFit')).toBe(true);
      await flushPromises();
      expect(store.draft!.widthLocked).toBe(false);
      expect(store.draft!.widthPx).toBe(640);
      await w.setProps({ layout: store.draft });
      expect(page(w).classList.contains('locked')).toBe(false);
      expect(commands.run('view.layoutWidthFixed')).toBe(true);
      await flushPromises();
      expect(store.draft!.widthLocked).toBe(true);
      expect(store.draft!.widthPx).toBe(640);
      w.unmount();
    });

    it('the first Fixed of a layout never fixed sends the width on screen; later ones none', async () => {
      setActivePinia(createPinia());
      const calls: [boolean, number | null][] = [];
      const layout: Layout = { ...preset('book'), widthLocked: false, widthPx: null };
      const w = mount(FontLayout, {
        props: {
          layout,
          face: inter,
          width: null,
          setWidthLock: async (locked: boolean, px: number | null) => {
            calls.push([locked, px]);
          },
        },
        attachTo: document.body,
      });
      await flushPromises();
      const cell = w.get('.cell').element as HTMLElement;
      cell.getBoundingClientRect = () => ({ width: 612.7 }) as DOMRect;
      const commands = useCommandsStore();
      expect(commands.run('view.layoutWidthFixed')).toBe(true);
      await flushPromises();
      expect(calls).toEqual([[true, 612]]);
      await w.setProps({ layout: { ...layout, widthPx: 700 } });
      expect(commands.run('view.layoutWidthFixed')).toBe(true);
      await flushPromises();
      expect(calls[1]).toEqual([true, null]);
      w.unmount();
    });

    describe('the page edges (framed)', () => {
      const framed = (setWidthLock: (l: boolean, px: number | null) => Promise<void>) =>
        locking({ framed: true, bounds: MOCK_LAYOUT_BOUNDS, setWidthLock });
      const edge = (w: W, side: 'start' | 'end') => w.get(`[data-testid="layout-edge-${side}"]`);
      /** jsdom has no PointerEvent; a MouseEvent with a pointerId does. */
      function pointer(target: Element, type: string, x: number): void {
        const e = new MouseEvent(type, { clientX: x, button: 0, bubbles: true });
        Object.defineProperty(e, 'pointerId', { value: 1 });
        target.dispatchEvent(e);
      }
      const range = MOCK_LAYOUT_BOUNDS.widthPx!;

      it('are named separators with the core range, only while the width is fixed', async () => {
        const { w } = await framed(async () => undefined);
        for (const side of ['start', 'end'] as const) {
          const e = edge(w, side);
          expect(e.attributes('role')).toBe('separator');
          expect(e.attributes('tabindex')).toBe('0');
          expect(e.attributes('aria-valuemin')).toBe(String(range.min));
          expect(e.attributes('aria-valuemax')).toBe(String(range.max));
          expect(e.attributes('aria-valuenow')).toBe('500');
        }
        expect(edge(w, 'start').attributes('aria-label')).toBe('Page width, left edge');
        expect(edge(w, 'end').attributes('aria-label')).toBe('Page width, right edge');
        expect(w.emitted('shown-width')!.at(-1)).toEqual([500]);
        await w.setProps({ layout: { ...preset('book'), widthLocked: false } });
        expect(w.find('[data-testid="layout-edge-end"]').exists()).toBe(false);
        // Without the core's width range there is nothing to clamp to: no edges.
        await w.setProps({
          layout: preset('book'),
          bounds: { ...MOCK_LAYOUT_BOUNDS, widthPx: null },
        });
        expect(w.find('[data-testid="layout-edge-end"]').exists()).toBe(false);
        w.unmount();
      });

      it('a drag shows the width live, centred, and saves it once when it ends', async () => {
        const calls: (number | null)[] = [];
        const { w } = await framed(async (_l, px) => {
          calls.push(px);
        });
        const end = edge(w, 'end').element;
        pointer(end, 'pointerdown', 100);
        pointer(end, 'pointermove', 130);
        await flushPromises();
        // 30 px outward on one edge is 60 px of width: both sides move.
        expect(page(w).style.getPropertyValue('--fm-layout-width')).toBe('560px');
        expect(w.emitted('shown-width')!.at(-1)).toEqual([560]);
        pointer(end, 'pointermove', 140);
        await flushPromises();
        expect(calls).toEqual([]);
        pointer(end, 'pointerup', 140);
        await flushPromises();
        expect(calls).toEqual([580]);
        w.unmount();
      });

      it('Escape during a drag puts the width back and saves nothing', async () => {
        const calls: (number | null)[] = [];
        const { w } = await framed(async (_l, px) => {
          calls.push(px);
        });
        const start = edge(w, 'start').element;
        pointer(start, 'pointerdown', 100);
        pointer(start, 'pointermove', 80);
        await flushPromises();
        expect(page(w).style.getPropertyValue('--fm-layout-width')).toBe('540px');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flushPromises();
        expect(page(w).style.getPropertyValue('--fm-layout-width')).toBe('500px');
        pointer(start, 'pointerup', 80);
        await flushPromises();
        expect(calls).toEqual([]);
        w.unmount();
      });

      it('the arrow keys move the edge they are on, Shift ten steps', async () => {
        const calls: (number | null)[] = [];
        const { w } = await framed(async (_l, px) => {
          calls.push(px);
        });
        const step = range.step!;
        await edge(w, 'end').trigger('keydown', { key: 'ArrowRight' });
        await flushPromises();
        expect(calls).toEqual([500 + step]);
        // The core's width comes back; the next key starts from it.
        await w.setProps({ width: 500 + step });
        // The start edge moved right: narrower, by ten steps with Shift.
        await edge(w, 'start').trigger('keydown', { key: 'ArrowRight', shiftKey: true });
        await edge(w, 'end').trigger('keydown', { key: 'ArrowUp' });
        await flushPromises();
        expect(calls).toEqual([500 + step, 500 + step - 10 * step]);
        w.unmount();
      });
    });

    it('has no lock button without a way to change the lock', async () => {
      setActivePinia(createPinia());
      const w = await show('book');
      expect(w.find('[data-testid="layout-width-lock"]').exists()).toBe(false);
      w.unmount();
    });
  });

  it('crossfades the page at the fast token when the face changes, with fadeFace (E50.3)', async () => {
    document.documentElement.style.setProperty('--fm-motion-fast', '120ms');
    const ghosts = () => document.querySelectorAll('.layout > .fm-crossfade[aria-hidden="true"]');
    try {
      const w = mount(FontLayout, {
        props: { layout: preset('book'), face: inter, fadeFace: true },
        attachTo: document.body,
      });
      await flushPromises();
      expect(ghosts()).toHaveLength(0);
      await w.setProps({ face: mono });
      await flushPromises();
      // The copy of the old page lies over the new one and fades out at 120 ms.
      expect(ghosts()).toHaveLength(1);
      const ghost = ghosts()[0] as HTMLElement;
      expect(ghost.classList.contains('fm-crossfade-hidden')).toBe(true);
      expect(ghost.style.getPropertyValue('--fm-transition-time')).toBe('var(--fm-motion-fast)');
      expect(ghost.querySelector('.block')!.getAttribute('style')).toContain(`fm-face-${inter.id}`);
      expect(style(w, 0).fontFamily).toContain(`fm-face-${mono.id}`);
      // The copy is not the page: one page, and its blocks are the new face's.
      expect(w.findAll('[data-testid="layout-page"]')).toHaveLength(1);
      expect(w.get('.layout').attributes('data-family')).toBe(String(mono.family));
      w.unmount();
    } finally {
      document.documentElement.style.removeProperty('--fm-motion-fast');
    }
  });

  it('with unnamed, leaves the face name and the tips to the parent (E50.3, E60.10)', async () => {
    const named = await show('book');
    expect(named.get('.head').text()).toContain(inter.familyName);
    named.unmount();
    const w = mount(FontLayout, {
      props: {
        layout: preset('book'),
        face: inter,
        unnamed: true,
        bounds: MOCK_LAYOUT_BOUNDS,
        setProps: async () => null,
        setWidthLock: async () => undefined,
      },
      attachTo: document.body,
    });
    await flushPromises();
    // Nothing is left in the head: no name, no info button, no sentence under it (E60.10).
    expect(w.find('.head').exists()).toBe(false);
    // The width is the Layout pane's control now (E60.8), not a button on the page.
    expect(w.find('[data-testid="layout-width-lock"]').exists()).toBe(false);
    // Each block is still described by the gesture sentence, for screen readers only.
    const hint = w.get('[data-testid="layout-hint"]');
    expect(hint.classes()).toContain('sr-only');
    expect(hint.text()).toContain('Drag a block sideways');
    const blocks = w
      .findAll('[aria-describedby]')
      .filter((b) => b.attributes('aria-describedby')!.split(' ').includes(hint.attributes('id')!));
    expect(blocks.length).toBe(preset('book').blocks.length);
    w.unmount();
  });

  it('cuts to a new face without fadeFace, and on a layout change', async () => {
    document.documentElement.style.setProperty('--fm-motion-fast', '120ms');
    const ghosts = () => document.querySelectorAll('.layout > .fm-crossfade[aria-hidden="true"]');
    try {
      const w = mount(FontLayout, {
        props: { layout: preset('book'), face: inter },
        attachTo: document.body,
      });
      await flushPromises();
      await w.setProps({ face: mono });
      await flushPromises();
      expect(ghosts()).toHaveLength(0);
      await w.setProps({ fadeFace: true, layout: preset('quote') });
      await flushPromises();
      expect(ghosts()).toHaveLength(0);
      w.unmount();
    } finally {
      document.documentElement.style.removeProperty('--fm-motion-fast');
    }
  });

  it('crossfades a block whose fade count goes up, from its old face to the new one (E45.3)', async () => {
    document.documentElement.style.setProperty('--fm-motion-move', '200ms');
    const ghosts = () => document.querySelectorAll('.cell > .fm-crossfade[aria-hidden="true"]');
    try {
      const w = mount(FontLayout, {
        props: { layout: preset('book'), face: inter, blockFaces: [null, null], fades: [0, 0] },
        attachTo: document.body,
      });
      await flushPromises();
      // A face change without a count change is a cut.
      await w.setProps({ blockFaces: [null, mono] });
      await flushPromises();
      expect(ghosts()).toHaveLength(0);
      await w.setProps({ blockFaces: [mono, mono], fades: [1, 0] });
      await flushPromises();
      const cell = w.get('.cell[data-index="0"]').element;
      const ghost = cell.lastElementChild as HTMLElement;
      // The copy over block 0 shows its old face and fades out; the block has the new one.
      expect(ghosts()).toHaveLength(1);
      expect(ghost.classList.contains('fm-crossfade-hidden')).toBe(true);
      expect(ghost.querySelector('.block')!.getAttribute('style')).toContain(`fm-face-${inter.id}`);
      expect(style(w, 0).fontFamily).toContain(`fm-face-${mono.id}`);
      expect(cell.querySelector(':scope > .host:not([aria-hidden])')!.classList).toContain(
        'fm-crossfade',
      );
      // Only block 0 faded; the copy is not counted as a block.
      expect(w.get('.cell[data-index="1"]').element.children).toHaveLength(1);
      expect(blocks(w)).toHaveLength(2);
      w.unmount();
    } finally {
      document.documentElement.style.removeProperty('--fm-motion-move');
    }
  });
});
