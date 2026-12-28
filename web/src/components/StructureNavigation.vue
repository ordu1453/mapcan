<script setup lang="ts">
// The tabs of a bus or a device: its overview, the object dictionary and the value structures. They only go from page to
// page; a structure is added and removed in the list on the overview (StructuresCard.vue)
import { computed } from "vue";
import { viewData } from "../store";
import { structurePages, structureTitle } from "../structures";
import type { Path } from "../types";
import { t } from "../i18n";

const props = defineProps<{ owner: Path; active: string }>();
const emit = defineEmits<{ select: [name: string] }>();
const names = computed(() => structurePages(viewData.value, props.owner));
</script>

<template>
  <nav v-if="names.length" class="structure-tabs doc-tabs" role="tablist" :aria-label="t('Structures')">
    <button class="tab" role="tab" :class="{ active: !active }" :aria-selected="!active" @click="emit('select', '')">{{ t("Overview") }}</button>
    <button v-for="n in names" :key="n" class="tab" role="tab" :class="{ active: active === n }" :aria-selected="active === n"
            @click="emit('select', n)">{{ structureTitle(viewData, owner, n) }}</button>
  </nav>
</template>
