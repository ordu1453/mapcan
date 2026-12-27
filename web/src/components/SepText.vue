<script setup lang="ts">
// A label like "BUP · Converter control unit": model.ts joins an abbreviation and a title with " · ".
// On screen that separator is the thin vertical line the headings use, never a dot.
import { computed } from "vue";
const props = defineProps<{ text?: string }>();
const parts = computed(() => String(props.text ?? "").split(" · "));
</script>

<template><template v-for="(p, i) in parts" :key="i"><span v-if="i" class="vsep" aria-hidden="true" />{{ p }}</template></template>
