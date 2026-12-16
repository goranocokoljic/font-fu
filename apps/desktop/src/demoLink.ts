// The deep link of the browser demo (E64.5): the website opens the demo on a view, e.g.
// Match by letters with `ROag` typed (`?mode=grid&letters=ROag`). The address only sets
// what the user could set; it hides nothing.
import type { DemoLink } from './demo';
import { ALL_FONTS_VIEW, usePreviewStore } from './stores/preview';
import { useViewsStore } from './stores/views';

/** Opens All fonts as `link` says; needs the app's Pinia. */
export function openDemoLink(link: DemoLink): void {
  const preview = usePreviewStore();
  if (link.mode) useViewsStore().setMode(ALL_FONTS_VIEW, link.mode);
  if (link.pangram) preview.chooseLanguage(ALL_FONTS_VIEW, link.pangram);
  if (link.letters) {
    preview.applyPreset(ALL_FONTS_VIEW, 'letters');
    preview.update(ALL_FONTS_VIEW, { letters: link.letters });
  }
}
