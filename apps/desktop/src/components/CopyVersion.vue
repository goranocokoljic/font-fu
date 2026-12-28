<script setup lang="ts">
// The version of one copy of a duplicate set. A string the API does not read as a version (a
// converter's note, E65.2) is no version: the component says so and shows the string after
// it, cut with an ellipsis and complete in its tooltip (E65.6).
import type { DuplicateSetCopy } from '../api/types';
import { versionText } from '../list/duplicateCopy';

defineProps<{ copy: DuplicateSetCopy | undefined }>();
</script>

<template>
  <span class="copy-version" data-testid="copy-version">
    <span class="value">{{ versionText(copy) }}</span>
    <span
      v-if="copy?.versionReadable === false && copy.version"
      class="raw"
      :title="copy.version"
      data-testid="copy-version-raw"
      ><bdi>{{ copy.version }}</bdi></span
    >
  </span>
</template>

<style scoped>
.copy-version {
  display: inline-flex;
  gap: var(--fm-space-2);
  align-items: baseline;
  min-width: 0;
  max-width: 100%;
}
.value {
  flex: none;
}
.raw {
  min-width: 0;
  max-width: 32ch;
  overflow: hidden;
  font-weight: 400;
  color: var(--fm-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
