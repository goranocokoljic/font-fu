// A line of text the core draws as an image (`render_preview`), for a face the webview
// did not load (E65.5): at the specimen's size times the device's pixel ratio, in the
// theme's text colour on a transparent ground. It is asked for again when the theme or
// the interface size changes. The images are shared and kept by the `coreImages` store
// (E65.7). Nothing about the font is computed here: the pixels and, on failure, the reason
// are the core's.
import { computed, onBeforeUnmount, onMounted, type Ref, shallowRef, watch } from 'vue';
import { type CoreImage, type CoreText, useCoreImagesStore } from '../stores/coreImages';
import { useThemesStore } from '../stores/themes';
import { useInterfaceFactor } from './trueSize';

export type { CoreImage, CoreText } from '../stores/coreImages';

export interface CoreDrawing {
  /** The image; null until it arrives, on failure and with nothing to draw. */
  image: Readonly<Ref<CoreImage | null>>;
  /** The API's error when the core could not draw the text either, else null. */
  error: Readonly<Ref<unknown>>;
}

export interface CoreImageOptions {
  /** The element whose surface gives the colour (a specimen on ink has its own); else the root. */
  host?: Ref<HTMLElement | null>;
  /** The theme's colour variable; the text colour by default. */
  color?: () => string;
}

/** The colour as the CSS hex `render_preview` takes; undefined when unreadable. */
function colorOf(el: HTMLElement, name: string): string | undefined {
  const value = getComputedStyle(el).getPropertyValue(name).trim();
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : undefined;
}

interface Held {
  key: string;
  sizePx: number;
}

/** Draws what `want` gives; null draws nothing (the webview loaded the face, or still loads it). */
export function useCoreImage(
  want: () => CoreText | null,
  options: CoreImageOptions = {},
): CoreDrawing {
  const images = useCoreImagesStore();
  const themes = useThemesStore();
  const factor = useInterfaceFactor();
  /** What is shown, and what replaces it once the core has answered. */
  const shown = shallowRef<Held | null>(null);
  const next = shallowRef<Held | null>(null);

  function clear(slot: Ref<Held | null>): void {
    if (slot.value) images.release(slot.value.key);
    slot.value = null;
  }

  /** The answered `next` takes the place of what was shown. */
  function advance(): void {
    if (!next.value || !images.answer(next.value.key)) return;
    clear(shown);
    shown.value = next.value;
    next.value = null;
  }

  function draw(): void {
    const job = want();
    if (!job?.text) {
      clear(next);
      clear(shown);
      return;
    }
    const host = options.host?.value ?? document.documentElement;
    const key = images.hold(job, colorOf(host, options.color?.() ?? '--fm-fg'));
    clear(next);
    next.value = { key, sizePx: job.sizePx };
    advance();
  }

  const look = () => {
    const job = want();
    return JSON.stringify([job?.sizePx, job?.variations, job?.features, options.color?.()]);
  };
  // After the render (`post`): App.vue has put the theme on the root by then.
  watch(
    [() => want()?.face, () => want()?.text],
    () => {
      // Another face or text: the old image would show the wrong thing.
      clear(shown);
      draw();
    },
    { flush: 'post' },
  );
  // The old image stays until the new one is there, so the specimen does not blink.
  watch([look, () => themes.scheme, () => themes.activeId, factor, () => images.scale], draw, {
    flush: 'post',
  });
  watch(() => next.value && images.answer(next.value.key), advance, { flush: 'sync' });
  onMounted(draw);
  onBeforeUnmount(() => {
    clear(next);
    clear(shown);
  });

  const answer = computed(() => (shown.value ? images.answer(shown.value.key) : undefined));
  return {
    image: computed(() => {
      const image = answer.value?.image;
      if (!image || !shown.value) return null;
      // A size that is still being dragged: the old image, at the new size.
      const by = (want()?.sizePx ?? shown.value.sizePx) / shown.value.sizePx;
      return by === 1
        ? image
        : { url: image.url, width: image.width * by, height: image.height * by };
    }),
    error: computed(() => answer.value?.error ?? null),
  };
}
