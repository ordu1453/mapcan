<script setup lang="ts">
import SepText from "./SepText.vue";
import { computed, inject, nextTick, ref, watch, type Ref } from "vue";
import { canRename } from "../edit";
import { getAt, isLink, pathKey, samePath, startsWith, txt, worst, type TreeNode, type TreeSearch } from "../model";
import { openNode } from "../nav";
import { diagsByNode, lang, store, viewData } from "../store";
import InlineRename from "./InlineRename.vue";
import TreeIcon from "./TreeIcon.vue";
import { N_, t } from "../i18n";
import { LEVEL_ICONS } from "../levelIcons";
import type { Level, Path } from "../types";

const props = defineProps<{
  node: TreeNode;
  depth: number;
  expanded: Set<string>;
  found: TreeSearch | null;   // null: no search
}>();
const emit = defineEmits<{ toggle: [key: string]; menu: [node: TreeNode, e: MouseEvent] }>();
/** The node whose menu is open: its row stays marked. */
const menuKey = inject<Ref<string | null>>("tree-menu");

const DIR_TITLE: Record<string, string> = { tx: N_("TX — sent by the device"), rx: N_("RX — received by the device (command)") };

const open = computed(() => !!props.found || props.expanded.has(props.node.key));
const kids = computed(() =>
  props.found ? props.node.children.filter((c) => props.found!.visible.has(c.key)) : props.node.children,
);
/** Signals of the frame the search has found: they are in the tree only then. */
const hits = computed(() => props.found?.signals.get(props.node.key) ?? []);
const own = computed(() => worst(diagsByNode.value.get(props.node.key)));
// The worst message of the nodes under the given keys (themselves and what is below them), or null: a message that
// is hidden by a closed branch is shown on the level above, so it is not lost
function worstUnder(keys: string[], self = true): string | null {
  let lvl: string | null = null;
  for (const [k, ds] of diagsByNode.value) {
    if (!keys.some((p) => (self && k === p) || k.startsWith(p + "/"))) continue;
    const w = worst(ds);
    if (w === "error") return "error";
    if (w === "warning") lvl = "warning";
  }
  return lvl;
}
const nested = computed(() => (open.value && kids.value.length ? null : worstUnder([props.node.key], false)));
// The icon of the node's own message, or a paler one when the message is deeper in a closed branch
const level = computed(() => (own.value ?? nested.value) as Level | null);

// A frame selected through a link is highlighted only in the link, not at its sender (and the other way round)
const selected = computed(() => samePath(store.selected, props.node.path)
  && (store.selectedVia ?? undefined) === props.node.receiver && (store.selectedSender ?? undefined) === props.node.sender);
const link = computed(() => isLink(props.node));
const linkTitle = computed(() => (props.node.from !== undefined
  ? t("Receives the frame from {sender}", { sender: props.node.from || t("outside the map") })
  : props.node.to !== undefined ? t("Sends the frame described at its receiver {device}", { device: props.node.to })
    : undefined));
const linkKind = computed(() => (props.node.to !== undefined ? t("sender link") : t("receiver link")));
const onPath = computed(() => !selected.value && startsWith(store.selected, props.node.path));
const match = computed(() => !!props.found?.matched.has(props.node.key));

// The tree shows titles for people, not identifiers: a double click edits what is visible.
// A device shows its title, after its abbreviation, each part edited with its own double click; flags and SDO have no title, so the name is edited.
type Part = "name" | "short" | "title";
const renaming = ref<Part | null>(null);
const nodeData = computed(() => (viewData.value ? getAt(viewData.value, props.node.path) : null));
const titled = computed(() => ["bus", "device", "frame", "signal"].includes(props.node.kind));
const title = computed(() => txt(nodeData.value?.title, lang.value));
// No title yet: the edit field opens with the identifier the tree shows now
const partValue = (p: Part) => (p === "title" ? title.value || nodeData.value?.name || "" : nodeData.value?.[p] ?? "");
const short = computed(() => (props.node.kind === "device" ? nodeData.value?.short : "") || "");
// One line has the name and the identifier; the rest, and a name that does not fit, is in the tooltip
const hint = computed(() => {
  if (!["bus", "device", "frame"].includes(props.node.kind)) return undefined;
  const name = (short.value ? `${short.value} · ${title.value || nodeData.value?.name}` : props.node.label).replaceAll(" · ", " | ");
  return [name, props.node.ident, props.node.meta, linkTitle.value].filter(Boolean).join("\n");
});
function startRename(field: Part) {
  if (!link.value && canRename(props.node.path)) renaming.value = field;
}

// A new bus or device: open the title for editing right away (it is required and filled in by default)
watch(() => store.renameRequest, (p) => {
  if (p && !link.value && samePath(p, props.node.path)) {
    store.renameRequest = null;
    startRename("title");
  }
}, { immediate: true });

// A frame or a signal only gets selected by a click: going through them, the tree does not jump. Their children open
// with the twisty or a click on the selected row; a bus or a device opens with a click.
const browsed = computed(() => props.node.kind === "frame" || props.node.kind === "signal");

function click(e: MouseEvent) {
  if (e.detail > 1) return;                  // the second click of a double click (renaming)
  const again = selected.value;
  void openNode(props.node.path, e, props.node.receiver ?? null, props.node.sender ?? null);
  if (!props.node.children.length) return;
  if (browsed.value) {
    if (again) emit("toggle", props.node.key);
  } else if (!props.expanded.has(props.node.key)) emit("toggle", props.node.key);
}

function contextMenu(e: MouseEvent) {
  if ((e.target as HTMLElement).matches("input")) return;       // the name being typed has the menu of a text field
  e.preventDefault();
  emit("menu", props.node, e);
}

/** A signal found by the search opens at the top of its page. */
async function openSignal(p: Path, e: Event) {
  await openNode(p, e);
  await nextTick();
  document.querySelector(".content")?.scrollTo({ top: 0 });
}
</script>

<template>
  <li>
    <!-- A link to another device's frame has its own data-key: scrolling to the selected frame goes to the original -->
    <div class="tree-row" :class="{ selected, 'on-path': onPath, match, link, included: !!node.file, 'menu-open': menuKey === node.key }"
         :style="{ paddingLeft: depth * 14 + 6 + 'px' }"
         :data-key="link ? node.key : pathKey(node.path)" @click="click" @contextmenu="contextMenu" :title="hint">
      <button type="button" class="twisty" :class="{ hidden: !node.children.length || !!found }" :aria-expanded="open"
              :aria-label="open ? t('Collapse') : t('Expand')" @click.stop="emit('toggle', node.key)">
        <svg class="chev" :class="{ open }" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
      </button>
      <TreeIcon :kind="node.kind" :dir="node.dir"
                :hint="node.kind === 'frame' ? (node.dir ? t(DIR_TITLE[node.dir]) : t('broadcast')) : undefined" />
      <InlineRename v-if="renaming" :path="node.path" :field="renaming" :value="partValue(renaming)"
                    @done="renaming = null" />
      <span v-else class="tname">
        <template v-if="short"><span class="tshort" @dblclick.stop="startRename('short')">{{ short }}</span><span class="vsep" aria-hidden="true" /></template>
        <!-- The click bubbles to the row, which opens the node -->
        <button type="button" class="node-link tlabel" :data-open="node.key" :aria-current="selected || undefined"
                :aria-label="node.label.includes(' · ') ? node.label.replaceAll(' · ', ', ') : undefined"
                @dblclick.stop="startRename(titled ? 'title' : 'name')"><template
          v-if="short">{{ title || nodeData.name }}</template><SepText v-else :text="node.label" /></button>
        <svg v-if="link" class="link-mark" viewBox="0 0 16 16" role="img" :aria-label="linkKind"><path d="M3 12V8a2 2 0 0 1 2-2h7M9.5 3.5L12 6l-2.5 2.5" /></svg>
      </span>
      <!-- Before the identifier, so that the identifiers stay in one column -->
      <svg v-if="level" class="tbadge" :class="[level, { nested: !own }]" viewBox="0 0 16 16" role="img" :aria-label="level">
        <title>{{ level }}</title><path :d="LEVEL_ICONS[level]" />
      </svg>
      <span v-if="node.sub" class="tsub mono" :title="node.subHint">{{ node.sub }}</span>
    </div>
    <ul v-if="hits.length">
      <li v-for="s in hits" :key="s.key">
        <button type="button" class="tree-row hit" :class="{ match: found!.matched.has(s.key), selected: samePath(store.selected, s.path) }"
                :style="{ paddingLeft: (depth + 1) * 14 + 24 + 'px' }" :title="s.hint || undefined" :data-open="s.key" :aria-current="samePath(store.selected, s.path) || undefined" @click="openSignal(s.path, $event)">
          <TreeIcon kind="signal" /><span class="tlabel"><SepText :text="s.label" /></span>
          <span v-if="s.ident" class="tsub mono">{{ s.ident }}</span>
        </button>
      </li>
    </ul>
    <!-- Frames of a device: those it sends, then those it receives; the icon shows the direction -->
    <ul v-if="open && kids.length">
      <TreeItem v-for="c in kids" :key="c.key" :node="c" :depth="depth + 1" :expanded="expanded" :found="found" @toggle="emit('toggle', $event)"
                @menu="(n, e) => emit('menu', n, e)" />
    </ul>
  </li>
</template>
