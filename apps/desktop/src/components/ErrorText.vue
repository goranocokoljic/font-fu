<script setup lang="ts">
// A failed request, shown (E59.4): the catalog's message for its code with the values in
// `<bdi>` (a path or a name keeps its own direction), the core's own sentence under it
// when the catalog could only give the general line of its kind, and the code after it.
// `around` puts the message inside a sentence of its own (`Download stopped: {message}`).
import { computed } from 'vue';
import { errorParts } from '../i18n';
import ErrorCode from './ErrorCode.vue';

const props = defineProps<{
  error: unknown;
  /** A sentence around the message: given a marker, it returns the sentence with the marker in it. */
  around?: (message: string) => string;
}>();

const MARK = '\u0000';

const view = computed(() => errorParts(props.error));
const frame = computed(() => {
  const sentence = props.around?.(MARK) ?? MARK;
  const at = sentence.indexOf(MARK);
  return at < 0
    ? { before: sentence, after: '' }
    : { before: sentence.slice(0, at), after: sentence.slice(at + MARK.length) };
});
</script>

<template>
  <span class="fm-error" data-testid="error-text"
    ><span class="fm-error-message"
      >{{ frame.before
      }}<template v-for="(part, i) in view.parts" :key="i"
        ><bdi v-if="part.value">{{ part.text }}</bdi
        ><template v-else>{{ part.text }}</template></template
      >{{ frame.after }}</span
    ><span v-if="view.detail" class="fm-error-detail">{{ view.detail }}</span
    ><ErrorCode :code="view.code"
  /></span>
</template>
