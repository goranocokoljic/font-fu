<script setup lang="ts">
// An error's own code (`folder.notFound`; E59.4), shown with its message: small, in the
// quiet text colour, in the monospace token, after the message. It is never translated,
// it can be selected and copied, and a screen reader reads it after the message, named.
// Nothing for an error without a code. DESIGN.md, "Errors", has the rule.
import { computed } from 'vue';
import { errorCode, t } from '../i18n';

const props = defineProps<{
  /** The failed request (an `ApiError`), or the code itself. */
  error?: unknown;
  code?: string | null;
}>();

/** A space before the code and after its spoken name. */
const SPACE = ' ';

const shown = computed(() => props.code ?? (props.error ? errorCode(props.error) : null));
</script>

<template>
  <!-- The spaces are interpolated: the compiler drops a bare one next to a tag. -->
  <span v-if="shown" class="fm-error-code" data-testid="error-code"
    >{{ SPACE }}<span class="sr-only">{{ t('common.errorCode') + SPACE }}</span
    ><code translate="no">{{ shown }}</code></span
  >
</template>
