<script setup lang="ts">
import Icon from "./Icon.vue";
// Revision history (document.history): the list of entries or the changes of one entry.
import { computed, ref } from "vue";
import { addRevision } from "../edit";
import type { FieldDef } from "@mapcan/forms";
import { getAt } from "../model";
import { actions, store } from "../store";
import type { Path } from "../types";
import FieldInput from "./FieldInput.vue";
import RevisionTimeline from "./RevisionTimeline.vue";
import { t } from "../i18n";

const props = defineProps<{ path: Path }>();

const readonly = computed(() => !!store.state?.readonly);
const diags = computed(() => store.state?.diagnostics ?? []);
const history = computed<any[]>(() => store.state?.data?.document?.history ?? []);
const isEntry = computed(() => props.path.length === 3);
const entry = computed(() => (isEntry.value ? getAt(store.state?.data, props.path) : null));
const changes = computed<unknown[]>(() => entry.value?.changes ?? []);

const changeDef = (i: number): FieldDef => ({ key: String(i), label: `${i + 1}.`, type: "loc", wide: true });
const changeDiags = (i: number) => {
  const p = [...props.path, "changes", i];
  return diags.value.filter((d) => d.node.length >= p.length && p.every((x, k) => String(x) === String(d.node[k])));
};

function setChange(i: number, value: unknown) {
  const p = [...props.path, "changes", i];
  // An empty line removes the item rather than leaving an empty change in the document.
  void actions.apply([value == null ? { op: "remove", path: p } : { op: "set", path: p, value }]);
}

function removeChange(i: number) {
  void actions.apply([{ op: "remove", path: [...props.path, "changes", i] }]);
}

function moveChange(i: number, delta: number) {
  const to = i + delta;
  if (to < 0 || to >= changes.value.length) return;
  void actions.apply([{ op: "move", path: [...props.path, "changes", i], to }]);
}

const draft = ref("");
async function addChange() {
  const text = draft.value.trim();
  if (!text) return;
  if (await actions.apply([{ op: "insert", path: [...props.path, "changes"], value: text }])) draft.value = "";
}
</script>

<template>
  <!-- One entry: the list of changes -->
  <section v-if="isEntry" class="card">
    <h3>{{ t("Changes") }} <span class="muted">{{ changes.length }}</span></h3>
    <div class="history-changes">
      <div v-for="(c, i) in changes" :key="i" class="history-change">
        <FieldInput :def="changeDef(i)" :value="c" :diags="changeDiags(i)" :readonly="readonly"
                    @commit="setChange(i, $event)" />
        <span v-if="!readonly" class="history-change-act">
          <button class="icon" :title="t('Move up')" :disabled="i === 0" @click="moveChange(i, -1)">↑</button>
          <button class="icon" :title="t('Move down')" :disabled="i === changes.length - 1" @click="moveChange(i, 1)">↓</button>
          <button class="icon danger" :title="t('Delete item')" @click="removeChange(i)"><Icon name="close" /></button>
        </span>
      </div>
      <p v-if="!changes.length" class="muted">{{ t("No changes yet.") }}</p>
      <div v-if="!readonly" class="history-add">
        <input v-model="draft" :placeholder="t('New change — press Enter to add')" @keydown.enter="addChange" />
        <button :disabled="!draft.trim()" @click="addChange">{{ t("Add") }}</button>
      </div>
    </div>
  </section>

  <!-- The whole history: a timeline, or what an empty history is for -->
  <section v-else-if="history.length" class="card">
    <RevisionTimeline :entries="history" />
  </section>
  <section v-else class="card empty-state">
    <div class="es-icon">
      <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="M8 4.8V8l2.2 1.4" /></svg>
    </div>
    <h4>{{ t("No revisions yet") }}</h4>
    <p class="muted">{{ t("Add an entry with “+ Entry” or build one from the differences in “Compare versions” → “Add to history”.") }}</p>
    <button v-if="!readonly" class="primary" @click="addRevision">{{ t("+ First entry") }}</button>
  </section>
</template>
