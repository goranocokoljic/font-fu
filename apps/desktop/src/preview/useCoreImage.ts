// A line of text the core draws as an image (`render_preview`), for a face the webview
// did not load (E65.5): at the specimen's size times the device's pixel ratio, in the
// theme's text colour on a transparent ground. It is asked for again when the theme or
// the interface size changes. Nothing about the font is computed here: the pixels and,
// on failure, the reason are the core's.
import { type Ref, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useClient } from '../api/client';
import type { FaceId } from '../api/types';
import { useThemesStore } from '../stores/themes';
import { deviceScale } from '../stores/thumbnails';
import { useInterfaceFactor } from './trueSize';

/** What the core is asked to draw. */
export interface CoreText {
  face: FaceId;
  text: string;
  /** The specimen's font size, in CSS px. */
  sizePx: number;
}

/** An image the core drew: an object URL and its size in CSS px. */
export interface CoreImage {
  url: string;
  width: number;
  height: number;
}

export interface CoreDrawing {
  /** The image; null until it arrives, on failure and with nothing to draw. */
  image: Ref<CoreImage | null>;
  /** The API's error when the core could not draw the text either, else null. */
  error: Ref<unknown>;
}

/** The sizes `render_preview` takes, in px. */
const MIN_PX = 8;
const MAX_PX = 300;

/** The theme's text colour as the CSS hex `render_preview` takes; undefined when unreadable. */
function textColor(): string | undefined {
  const fg = getComputedStyle(document.documentElement).getPropertyValue('--fm-fg').trim();
  return /^#[0-9a-f]{3,8}$/i.test(fg) ? fg : undefined;
}

/** Draws what `want` gives; null draws nothing (the webview loaded the face, or still loads it). */
export function useCoreImage(want: () => CoreText | null): CoreDrawing {
  const themes = useThemesStore();
  const factor = useInterfaceFactor();
  const image = shallowRef<CoreImage | null>(null);
  const error = shallowRef<unknown>(null);
  // The webview's zoom is part of its pixel ratio, and a window can move to another screen.
  const scale = ref(deviceScale());
  const onResize = () => (scale.value = deviceScale());
  window.addEventListener('resize', onResize);

  let round = 0;
  function show(next: CoreImage | null): void {
    if (image.value) URL.revokeObjectURL(image.value.url);
    image.value = next;
  }

  async function draw(job: CoreText): Promise<void> {
    const mine = ++round;
    const px = Math.min(MAX_PX, Math.max(MIN_PX, Math.round(job.sizePx * scale.value)));
    try {
      const drawn = await useClient().renderPreview({
        face: job.face,
        text: job.text,
        sizePx: px,
        foreground: textColor(),
      });
      if (mine !== round) return;
      const ratio = px / job.sizePx;
      const blob = new Blob([new Uint8Array(drawn.png)], { type: 'image/png' });
      error.value = null;
      show({
        url: URL.createObjectURL(blob),
        width: drawn.width / ratio,
        height: drawn.height / ratio,
      });
    } catch (e) {
      if (mine !== round) return;
      show(null);
      error.value = e;
    }
  }

  function stop(): void {
    round++;
    show(null);
    error.value = null;
  }

  // After the render (`post`): App.vue has put the theme on the root by then.
  watch(
    () => {
      const job = want();
      return [job?.face, job?.text, job?.sizePx] as const;
    },
    () => {
      // Another face or text: the old image would show the wrong thing.
      stop();
      const job = want();
      if (job?.text) void draw(job);
    },
    { immediate: true, flush: 'post' },
  );
  watch(
    [() => themes.scheme, () => themes.activeId, factor, scale],
    () => {
      // The old image stays until the new one is there, so the specimen does not blink.
      const job = want();
      if (job?.text) void draw(job);
    },
    { flush: 'post' },
  );

  onBeforeUnmount(() => {
    window.removeEventListener('resize', onResize);
    stop();
  });
  return { image, error };
}
