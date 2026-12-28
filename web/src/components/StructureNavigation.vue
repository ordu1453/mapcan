<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { actions, store, viewData, toast } from "../store";
import { getAt, isCanopen, pathKey } from "../model";
import { effectiveStructure, structureNames, TEMPLATES } from "../structures";
import { withSdo } from "../od";
import type { Op, Path } from "../types";
import { t } from "../i18n";
import Icon from "./Icon.vue";

const props = defineProps<{ owner: Path; active: string }>();
const emit = defineEmits<{ select: [name: string] }>();
const adding = ref(false);
const more = ref(false);
// Another bus or device: the form for a new structure belongs to the one it was opened at
watch(() => pathKey(props.owner), () => { adding.value = false; });
const closeMore = () => { more.value = false; };
onMounted(() => window.addEventListener("click", closeMore));
onBeforeUnmount(() => window.removeEventListener("click", closeMore));
const name = ref("");
const kind = ref("enum");
const bus = computed(() => getAt(viewData.value, props.owner.slice(0, 2)));
const owner = computed(() => getAt(viewData.value, props.owner));
const readonly = computed(() => !!store.state?.readonly);
const names = computed(() => [
  ...(isCanopen(bus.value) && (owner.value?.objects_enabled !== false
    || (props.owner.length === 4 && bus.value?.objects_enabled !== false && (bus.value?.objects ?? []).some((o: { locked?: boolean }) => o.locked))) ? ["objects"] : []),
  ...structureNames(viewData.value, props.owner),
]);
const title = (n: string) => n === "objects" ? t("Objects")
  : effectiveStructure(viewData.value, props.owner, n)?.title === "States" ? t("States")
    : effectiveStructure(viewData.value, props.owner, n)?.title || n;
function locked(n: string) {
  if (n === "objects") return (bus.value?.objects ?? []).some((o: { locked?: boolean }) => o.locked);
  return (bus.value?.structures?.[n]?.locked ?? []).length > 0;
}
async function remove(n: string) {
  if (readonly.value || locked(n)) return;
  const path = n === "objects" ? [...props.owner, "objects_enabled"] : [...props.owner, "structures", n, "enabled"];
  const ops: Op[] = [{ op: "set", path, value: false }];
  const busPath = props.owner.slice(0, 2);
  if (await actions.apply(n === "objects" ? (d) => withSdo(d, busPath, ops) : ops) && props.active === n) emit("select", "");
}
async function add() {
  const n = name.value.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) { toast(t("Use an identifier: letters, digits and underscore.")); return; }
  if (names.value.includes(n)) { toast(t("This structure already exists.")); return; }
  if (n === "objects" && !isCanopen(bus.value)) { toast(t("Objects are available on CANopen buses.")); return; }
  const existing = owner.value?.structures?.[n];
  const value = { kind: TEMPLATES[n]?.kind ?? kind.value, values: {}, ...existing, enabled: true };
  const op = n === "objects" ? { op: "set" as const, path: [...props.owner, "objects_enabled"], value: true }
    : { op: "set" as const, path: [...props.owner, "structures", n], value };
  const busPath = props.owner.slice(0, 2);
  if (await actions.apply(n === "objects" ? (d) => withSdo(d, busPath, [op]) : [op])) { adding.value = false; name.value = ""; emit("select", n); }
}
</script>

<template>
  <!-- Tabs: Overview, Objects and the structures; "Structure" adds one, the "..." menu removes the open one -->
  <div class="structure-nav">
    <div class="structure-bar">
      <nav class="structure-tabs" role="tablist" :aria-label="t('Structures')">
        <button class="tab" role="tab" :data-l="t('Overview')" :class="{ active: !active }" :aria-selected="!active" @click="emit('select', '')">{{ t("Overview") }}</button>
        <button v-for="n in names" :key="n" class="tab" role="tab" :data-l="title(n)" :class="{ active: active === n }" :aria-selected="active === n"
                @click="emit('select', n)">{{ title(n) }}</button>
      </nav>
      <button v-if="!readonly" class="tab-add" :class="{ active: adding }" :aria-expanded="adding" @click="adding = !adding">
        <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>{{ t("Structure") }}
      </button>
      <span class="spacer" />
      <div v-if="!readonly && active" class="menu">
        <button class="icon" :title="t('More')" :aria-label="t('More')" aria-haspopup="menu" :aria-expanded="more" @click.stop="more = !more">
          <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h.01M8 8h.01M12.5 8h.01" /></svg>
        </button>
        <div v-if="more" class="dropdown" role="menu" @click="more = false">
          <button role="menuitem" class="dd-icon" :disabled="locked(active)"
                  :title="locked(active) ? t('Unlock the bus entries before removing this structure.') : undefined"
                  @click="remove(active)"><Icon name="trash" />{{ t("Remove structure") }}</button>
        </div>
      </div>
    </div>
    <form v-if="adding" class="structure-add" @submit.prevent="add">
      <input v-model="name" :aria-label="t('Identifier')" :placeholder="t('Identifier')" list="structure-presets" />
      <datalist id="structure-presets"><option v-for="n in (isCanopen(bus) ? ['states', 'eec', 'objects', 'warnings', 'fault', 'mode'] : [])" :key="n" :value="n" /></datalist>
      <select v-model="kind" :aria-label="t('Structure type')"><option value="enum">{{ t("Enumeration") }}</option><option value="bitmask">{{ t("Bit mask") }}</option></select>
      <button type="submit">{{ t("Add") }}</button>
    </form>
  </div>
</template>
