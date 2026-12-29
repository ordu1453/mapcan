<script setup lang="ts">
// The tabs of a bus or a device: its overview on the left and, at the right edge, the group of its structures (the object
// dictionary and the lists of values). The group works as a group of tabs in a browser, mirrored: it opens to the left
// from its name, the cross of a tab is before the tab, and the + for a new structure is after the last one, at the left.
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { getAt, isCanopen, pathKey } from "../model";
import { withSdo } from "../od";
import { actions, store, toast, viewData } from "../store";
import { groupOpen, structurePages, structureTitle, TEMPLATES } from "../structures";
import type { Op, Path } from "../types";
import { t } from "../i18n";
import Icon from "./Icon.vue";

const props = defineProps<{ owner: Path; active: string }>();
const emit = defineEmits<{ select: [name: string] }>();
const names = computed(() => structurePages(viewData.value, props.owner));
/** From the last to the first: the first one is beside the name of the group. */
const mirrored = computed(() => [...names.value].reverse());
const bus = computed(() => getAt(viewData.value, props.owner.slice(0, 2)));
const readonly = computed(() => !!store.state?.readonly);

// A structure opened by any way opens the group; it stays open on the overview and on the next device
watch(() => props.active, (name) => { if (name) groupOpen.value = true; }, { immediate: true });
function toggle() {
  groupOpen.value = !groupOpen.value;
  adding.value = false;
  if (!groupOpen.value && props.active) emit("select", "");       // as a browser leaves the tab of a closed group
}

const locked = (n: string) => (n === "objects" ? (bus.value?.objects ?? []).some((o: { locked?: boolean }) => o.locked)
  : (bus.value?.structures?.[n]?.locked ?? []).length > 0);
async function remove(n: string) {
  if (readonly.value) return;
  if (locked(n)) { toast(t("Unlock the bus entries before removing this structure.")); return; }
  const path = n === "objects" ? [...props.owner, "objects_enabled"] : [...props.owner, "structures", n, "enabled"];
  const ops: Op[] = [{ op: "set", path, value: false }];
  const was = props.active;
  if (await actions.apply(n === "objects" ? (d) => withSdo(d, props.owner.slice(0, 2), ops) : ops) && was === n) emit("select", "");
}

/** Delete on a tab is for its structure, not for the bus or the device of the page. */
function onTabKey(n: string, e: KeyboardEvent) {
  if (e.key !== "Delete") return;
  e.preventDefault();
  e.stopPropagation();
  void remove(n);
}

const adding = ref(false);
const name = ref("");
const kind = ref("enum");
const input = ref<HTMLInputElement | null>(null);
// Another bus or device: the form for a new structure belongs to the one it was opened at
watch(() => pathKey(props.owner), () => { adding.value = false; });
const form = ref<HTMLElement | null>(null);
const outside = (e: Event) => { if (!form.value?.contains(e.target as Node)) adding.value = false; };
watch(adding, (on) => (on ? window.addEventListener : window.removeEventListener)("pointerdown", outside));
onBeforeUnmount(() => window.removeEventListener("pointerdown", outside));
function openForm() {
  adding.value = !adding.value;
  name.value = "";
  if (adding.value) void nextTick(() => input.value?.focus());
}
async function add() {
  const n = name.value.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) { toast(t("Use an identifier: letters, digits and underscore.")); return; }
  if (names.value.includes(n)) { toast(t("This structure already exists.")); return; }
  if (n === "objects" && !isCanopen(bus.value)) { toast(t("Objects are available on CANopen buses.")); return; }
  const existing = getAt(viewData.value, props.owner)?.structures?.[n];
  const value = { kind: TEMPLATES[n]?.kind ?? kind.value, values: {}, ...existing, enabled: true };
  const op = n === "objects" ? { op: "set" as const, path: [...props.owner, "objects_enabled"], value: true }
    : { op: "set" as const, path: [...props.owner, "structures", n], value };
  const busPath = props.owner.slice(0, 2);
  if (await actions.apply(n === "objects" ? (d) => withSdo(d, busPath, [op]) : [op])) { adding.value = false; emit("select", n); }
}
</script>

<template>
  <nav class="structure-tabs doc-tabs">
    <div role="tablist" class="tabs">
      <button class="tab" role="tab" :class="{ active: !active }" :aria-selected="!active" @click="emit('select', '')">{{ t("Overview") }}</button>
    </div>
    <div v-if="names.length || !readonly" class="tab-group" :class="{ open: groupOpen }">
      <div v-if="groupOpen && !readonly" ref="form" class="menu">
        <button type="button" class="icon" :title="t('Add a structure')" :aria-label="t('Add a structure')" :aria-expanded="adding" @click="openForm"><Icon name="plus" /></button>
        <form v-if="adding" class="dropdown left structure-new" @submit.prevent="add">
          <label class="field"><span class="field-label">{{ t("Identifier") }}</span>
            <input ref="input" v-model="name" list="structure-presets" /></label>
          <datalist id="structure-presets"><option v-for="n in (isCanopen(bus) ? ['states', 'eec', 'objects', 'warnings', 'fault', 'mode'] : [])" :key="n" :value="n" /></datalist>
          <label class="field"><span class="field-label">{{ t("Structure type") }}</span>
            <select v-model="kind"><option value="enum">{{ t("Enumeration") }}</option><option value="bitmask">{{ t("Bit mask") }}</option></select></label>
          <button type="submit" class="primary">{{ t("Add") }}</button>
        </form>
      </div>
      <div v-if="groupOpen && names.length" id="structure-group" role="tablist" class="tabs" :aria-label="t('Structures')">
        <!-- The cross is for the mouse; from the keyboard Delete on the tab does the same -->
        <button v-for="n in mirrored" :key="n" class="tab" role="tab" :class="{ active: active === n }" :aria-selected="active === n"
                :aria-keyshortcuts="readonly ? undefined : 'Delete'" @click="emit('select', n)" @keydown="onTabKey(n, $event)">
          <span v-if="!readonly" class="tab-x" :class="{ off: locked(n) }" aria-hidden="true"
                :title="locked(n) ? t('Unlock the bus entries before removing this structure.') : t('Remove structure')"
                @click.stop="remove(n)"><Icon name="close" /></span>{{ structureTitle(viewData, owner, n) }}</button>
      </div>
      <button type="button" class="tab group-name" :aria-expanded="groupOpen" @click="toggle">
        <Icon :name="groupOpen ? 'chevr' : 'chevl'" />{{ t("Structures") }}<span class="muted">{{ names.length }}</span></button>
    </div>
  </nav>
</template>
