<script setup lang="ts">
// The structures of a bus or a device, as a list like its frames: open, remove, and "+ Structure" in the heading.
import { computed, ref, watch } from "vue";
import { getAt, isCanopen, pathKey } from "../model";
import { withSdo } from "../od";
import { actions, store, toast, viewData } from "../store";
import { effectiveStructure, structurePages, structureTitle, TEMPLATES } from "../structures";
import type { Op, Path } from "../types";
import { t } from "../i18n";

const props = defineProps<{ owner: Path }>();
const emit = defineEmits<{ select: [name: string] }>();
const adding = ref(false);
const name = ref("");
const kind = ref("enum");
// Another bus or device: the form for a new structure belongs to the one it was opened at
watch(() => pathKey(props.owner), () => { adding.value = false; });
const bus = computed(() => getAt(viewData.value, props.owner.slice(0, 2)));
const owner = computed(() => getAt(viewData.value, props.owner));
const readonly = computed(() => !!store.state?.readonly);
const names = computed(() => structurePages(viewData.value, props.owner));
const kindOf = (n: string) => (n === "objects" ? t("Object dictionary")
  : effectiveStructure(viewData.value, props.owner, n)?.kind === "bitmask" ? t("Bit mask") : t("Enumeration"));
function locked(n: string) {
  if (n === "objects") return (bus.value?.objects ?? []).some((o: { locked?: boolean }) => o.locked);
  return (bus.value?.structures?.[n]?.locked ?? []).length > 0;
}
async function remove(n: string) {
  if (readonly.value || locked(n)) return;
  const path = n === "objects" ? [...props.owner, "objects_enabled"] : [...props.owner, "structures", n, "enabled"];
  const ops: Op[] = [{ op: "set", path, value: false }];
  await actions.apply(n === "objects" ? (d) => withSdo(d, props.owner.slice(0, 2), ops) : ops);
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
  <section v-if="names.length || !readonly" class="card structures">
    <h3>{{ t("Structures") }} <span class="muted">{{ names.length }}</span>
      <span v-if="!readonly" class="card-actions">
        <button class="small" :aria-expanded="adding" @click="adding = !adding">+ {{ t("Structure") }}</button>
      </span>
    </h3>
    <form v-if="adding" class="structure-add" @submit.prevent="add">
      <input v-model="name" :aria-label="t('Identifier')" :placeholder="t('Identifier')" list="structure-presets" />
      <datalist id="structure-presets"><option v-for="n in (isCanopen(bus) ? ['states', 'eec', 'objects', 'warnings', 'fault', 'mode'] : [])" :key="n" :value="n" /></datalist>
      <select v-model="kind" :aria-label="t('Structure type')"><option value="enum">{{ t("Enumeration") }}</option><option value="bitmask">{{ t("Bit mask") }}</option></select>
      <button type="submit">{{ t("Add") }}</button>
    </form>
    <table v-if="names.length" class="list">
      <tbody>
        <tr v-for="n in names" :key="n" class="clickable" @click="emit('select', n)">
          <td><button type="button" class="node-link">{{ structureTitle(viewData, props.owner, n) }}</button></td>
          <td class="muted">{{ kindOf(n) }}</td>
          <td v-if="!readonly" class="act"><button class="icon danger" :disabled="locked(n)" :aria-label="t('Remove structure')"
            :title="locked(n) ? t('Unlock the bus entries before removing this structure.') : t('Remove structure')"
            @click.stop="remove(n)"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></td>
        </tr>
      </tbody>
    </table>
    <p v-else-if="!adding" class="muted">{{ t("Named lists of values for the signals: states, error codes, flags.") }}</p>
  </section>
</template>
