<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ownerPath } from "../model";
import { actions, diagnostics, store, yamlLine, yamlLocal } from "../store";
import type { Diagnostic, Level } from "../types";
import { t } from "../i18n";
import { LEVEL_ICONS as ICONS } from "../levelIcons";

const LEVELS: Level[] = ["error", "warning", "info"];
const LEVEL_NAMES: Record<Level, string> = { error: t("errors"), warning: t("warnings"), info: t("notes") };
const show = ref<Record<Level, boolean>>({ error: true, warning: true, info: false });

const all = diagnostics;
// The messages are about the YAML tab's draft that is not applied yet (e.g. it has a syntax error).
const draft = computed(() => yamlLocal.value && !!store.yaml.diags);
const counts = computed(() => ({
  error: all.value.filter((d) => d.level === "error").length,
  warning: all.value.filter((d) => d.level === "warning").length,
  info: all.value.filter((d) => d.level === "info").length,
}));
const items = computed(() => all.value.filter((d) => show.value[d.level]));
const problems = computed(() => counts.value.error + counts.value.warning > 0);
// The most severe message, shown in the bar while the list is collapsed.
const first = computed(() => all.value.find((d) => d.level === "error") ?? all.value.find((d) => d.level === "warning") ?? null);

// Collapsed while the map is clean, opens by itself when the first problem appears.
// A list the user collapsed by hand stays collapsed.
const open = ref(problems.value);
let closedByUser = false;
watch(problems, (now) => { open.value = now && !closedByUser; });

function toggle() {
  open.value = !open.value;
  closedByUser = !open.value;
}

// A count opens the list with that level; in the open list it switches the level on or off.
function level(l: Level) {
  if (!open.value) {
    show.value[l] = true;
    open.value = true;
    closedByUser = false;
  } else {
    show.value[l] = !show.value[l];
  }
}

function go(d: Diagnostic) {
  // Paths of the draft may not match the tree: go to the line only.
  if (draft.value) {
    store.tab = "yaml";
    store.revealLine = yamlLine(d);
    return;
  }
  if (!store.state?.data || !d.node.length) store.tab = "yaml";
  // In the YAML tab a message about an included file opens that file at its line
  if (store.tab === "yaml") void actions.openYaml(d.part?.file ?? null, d.part?.line ?? d.line);
  if (d.node.length && store.state?.data) {
    actions.select(ownerPath(d.node));
    store.focusPath = d.node;
    // The message is not on a form field (on the node or a table): do not keep the target, so it does not fire later
    setTimeout(() => { if (store.focusPath === d.node) store.focusPath = null; }, 500);
  }
}
</script>

<template>
  <section class="diag-panel" :class="{ closed: !open }">
    <header :class="{ clean: !problems }">
      <button type="button" class="diag-toggle" :aria-expanded="open" @click="toggle">
        <svg class="i chev" :class="{ up: !open }" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
        <b>{{ t("Validation") }}</b>
      </button>
      <button v-for="lvl in LEVELS" v-show="problems || (lvl === 'info' && counts.info)" :key="lvl" type="button" class="diag-count" :class="[lvl, { off: open && !show[lvl], zero: !counts[lvl] }]"
              :aria-pressed="open ? show[lvl] : undefined" :title="`${LEVEL_NAMES[lvl]}: ${counts[lvl]}`"
              @click="level(lvl)">
        <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path :d="ICONS[lvl]" /></svg>
        <span v-if="open" class="diag-count-name">{{ LEVEL_NAMES[lvl] }}</span>
        <b>{{ counts[lvl] }}</b>
      </button>
      <span v-if="draft" class="badge warning">{{ t("YAML text not applied") }}</span>
      <span v-if="!problems" class="diag-valid">
        <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM5.2 8.2l2 2 3.6-4" /></svg>
        {{ t("Map is valid") }}
      </span>
      <button v-else-if="!open && first" type="button" class="diag-first" :class="first.level" @click="go(first)">
        <span class="mono loc">{{ first.line ? t("line {line}", { line: first.line }) : "" }}</span>
        <span class="msg">{{ first.message }}</span>
      </button>
    </header>
    <ul v-if="open">
      <li v-for="(d, i) in items" :key="i" :class="d.level" @click="go(d)">
        <svg class="i lvl" viewBox="0 0 16 16" aria-hidden="true"><path :d="ICONS[d.level]" /></svg>
        <span class="mono loc">{{ d.line ? t("line {line}", { line: d.line }) : "" }}</span>
        <span class="mono code">{{ d.code }}</span>
        <button type="button" class="node-link msg">{{ d.message }}</button>
        <span class="mono path muted" :title="d.path"><bdi>{{ d.path }}</bdi></span>
      </li>
      <li v-if="!items.length" class="muted empty">{{ t("No messages at the selected levels.") }}</li>
    </ul>
  </section>
</template>
