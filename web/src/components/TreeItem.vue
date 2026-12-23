<script setup lang="ts">
import SepText from "./SepText.vue";
import { computed, nextTick, ref, watch } from "vue";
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
  /** The frame is in a direction group of its device (the device's row draws the group's header). */
  group?: DirGroup;
}>();
const emit = defineEmits<{ toggle: [key: string] }>();

type DirGroup = "tx" | "rx";
type Item =
  | { key: string; header: DirGroup; count: number }
  | { key: string; node: TreeNode; depth: number; group?: DirGroup };

const DIR_TITLE: Record<string, string> = { tx: N_("TX — sent by the device"), rx: N_("RX — received by the device (command)") };

const open = computed(() => !!props.found || props.expanded.has(props.node.key));
const kids = computed(() =>
  props.found ? props.node.children.filter((c) => props.found!.visible.has(c.key)) : props.node.children,
);
/** Signals of the frame the search has found: they are in the tree only then. */
const hits = computed(() => props.found?.signals.get(props.node.key) ?? []);
const own = computed(() => worst(diagsByNode.value.get(props.node.key)));
// The worst message of the nodes under the given keys (themselves and what is below them), or null: a message that
// is hidden by a closed branch or a collapsed group is shown on the level above, so it is not lost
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
const nested = computed(() => {
  if (!(open.value && kids.value.length)) return worstUnder([props.node.key], false);
  // An open device whose group is collapsed: the messages of the hidden frames
  const hidden = framesOfGroups(collapsed.value);
  return hidden.length ? worstUnder(hidden) : null;
});
const groupLevel = (g: DirGroup) => (collapsed.value.has(g) ? worstUnder(framesOfGroups(new Set([g]))) as Level | null : null);
// The icon of the node's own message, or a paler one when the message is deeper in a closed branch
const level = computed(() => (own.value ?? nested.value) as Level | null);

// Frames of a device are in two groups, "Transmits" and "Receives": a header with a count and a collapse each.
const collapsed = ref(new Set<DirGroup>());
function groupsOfKids(): Map<string, DirGroup> {
  const m = new Map<string, DirGroup>();
  let cur: DirGroup | undefined;
  for (const c of props.node.children) {
    if (c.kind !== "frame") {
      cur = undefined;
      continue;
    }
    if (c.frameGroup) cur = c.frameGroup;
    if (cur) m.set(c.key, cur);
  }
  return m;
}
function framesOfGroups(gs: Set<DirGroup>): string[] {
  if (!gs.size) return [];
  const groups = groupsOfKids();
  return props.node.children.filter((c) => gs.has(groups.get(c.key) as DirGroup)).map((c) => c.key);
}
const items = computed<Item[]>(() => {
  const groups = props.node.kind === "device" ? groupsOfKids() : new Map<string, DirGroup>();
  const counts = new Map<DirGroup, number>();
  // A search counts the frames it shows
  for (const c of kids.value) {
    const g = groups.get(c.key);
    if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  const out: Item[] = [];
  const seen = new Set<DirGroup>();
  for (const c of kids.value) {
    const g = groups.get(c.key);
    if (g && !seen.has(g)) {
      seen.add(g);
      out.push({ key: "group:" + g, header: g, count: counts.get(g) ?? 0 });
    }
    if (g && !props.found && collapsed.value.has(g)) continue;
    out.push({ key: c.key, node: c, depth: props.depth + 1 + (g ? 1 : 0), group: g });
  }
  return out;
});
function toggleGroup(g: DirGroup) {
  const s = new Set(collapsed.value);
  if (s.has(g)) s.delete(g);
  else s.add(g);
  collapsed.value = s;
}
// Going to a frame in a collapsed group (from the Validation panel, a link) opens the group
watch(() => store.selected, (p) => {
  if (!collapsed.value.size) return;
  const groups = groupsOfKids();
  for (const c of props.node.children) {
    const g = groups.get(c.key);
    if (g && collapsed.value.has(g) && startsWith(p, c.path)
      && (store.selectedVia ?? undefined) === c.receiver && (store.selectedSender ?? undefined) === c.sender) toggleGroup(g);
  }
});

// Bus, device and frame have a second line: what is inside, instead of an identifier at the edge of the row
const two = computed(() => ["bus", "device", "frame"].includes(props.node.kind));
const ident = computed(() => (props.node.kind === "bus" ? props.node.ident : props.node.sub));

// A frame selected through a link is highlighted only in the link, not at its sender (and the other way round)
const selected = computed(() => samePath(store.selected, props.node.path)
  && (store.selectedVia ?? undefined) === props.node.receiver && (store.selectedSender ?? undefined) === props.node.sender);
const link = computed(() => isLink(props.node));
const linkTitle = computed(() => (props.node.from !== undefined
  ? t("Receives the frame from {sender}", { sender: props.node.from || t("outside the map") })
  : props.node.to !== undefined ? t("Sends the frame described at its receiver {device}", { device: props.node.to })
    : undefined));
const onPath = computed(() => !selected.value && startsWith(store.selected, props.node.path));
const match = computed(() => !!props.found?.matched.has(props.node.key));

// The tree shows titles for people, not identifiers: a double click edits what is visible.
// A device shows its title, with the abbreviation under it, each part edited with its own double click; flags and SDO have no title, so the name is edited.
type Part = "name" | "short" | "title";
const renaming = ref<Part | null>(null);
const nodeData = computed(() => (viewData.value ? getAt(viewData.value, props.node.path) : null));
const titled = computed(() => ["bus", "device", "frame", "signal"].includes(props.node.kind));
const title = computed(() => txt(nodeData.value?.title, lang.value));
// No title yet: the edit field opens with the identifier the tree shows now
const partValue = (p: Part) => (p === "title" ? title.value || nodeData.value?.name || "" : nodeData.value?.[p] ?? "");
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

/** A signal found by the search opens at the top of its page. */
async function openSignal(p: Path, e: Event) {
  await openNode(p, e);
  await nextTick();
  document.querySelector(".content")?.scrollTo({ top: 0 });
}
</script>

<template>
  <li :class="group ? 'grp-' + group : undefined" :style="group ? { '--rule': (depth - 1) * 14 + 11 + 'px' } : undefined">
    <!-- A link to another device's frame has its own data-key: scrolling to the selected frame goes to the original -->
    <div class="tree-row" :class="{ selected, 'on-path': onPath, match, link, included: !!node.file, two }"
         :style="{ paddingLeft: depth * 14 + 6 + 'px' }"
         :data-key="link ? node.key : pathKey(node.path)" @click="click" :title="linkTitle">
      <button type="button" class="twisty" :class="{ hidden: !node.children.length || !!found }" :aria-expanded="open"
              :aria-label="open ? t('Collapse') : t('Expand')" @click.stop="emit('toggle', node.key)">
        <svg class="chev" :class="{ open }" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
      </button>
      <TreeIcon :kind="node.kind" :dir="node.dir"
                :hint="node.kind === 'frame' ? (node.dir ? t(DIR_TITLE[node.dir]) : t('broadcast')) : undefined" />
      <InlineRename v-if="renaming" :path="node.path" :field="renaming" :value="partValue(renaming)"
                    @done="renaming = null" />
      <span v-else class="tbody">
        <span class="tline">
          <!-- The click bubbles to the row, which opens the node -->
          <button type="button" class="node-link tlabel" :data-open="node.key" :aria-current="selected || undefined"
                  :aria-label="node.label.includes(' · ') ? node.label.replaceAll(' · ', ', ') : undefined"
                  @dblclick.stop="startRename(titled ? 'title' : 'name')"><template
            v-if="node.kind === 'device' && nodeData?.short">{{ title || nodeData.name }}</template><SepText v-else :text="node.label" /></button>
          <svg v-if="link" class="link-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 12V8a2 2 0 0 1 2-2h7M9.5 3.5L12 6l-2.5 2.5" /></svg>
        </span>
        <span v-if="two" class="tline2">
          <span v-if="node.kind === 'device' && nodeData?.short" class="mono" @dblclick.stop="startRename('short')">{{ nodeData.short }}</span>
          <span v-if="ident" class="mono" :title="node.kind === 'bus' ? undefined : node.subHint">{{ ident }}</span>
          <span v-if="link && found" class="tlink">{{ node.to !== undefined ? t("sender link") : t("receiver link") }}</span>
          <span v-else-if="node.meta">{{ node.meta }}</span>
        </span>
      </span>
      <span v-if="node.sub && (!two || node.kind === 'bus')" class="tsub mono" :title="node.subHint">{{ node.sub }}</span>
      <svg v-if="level" class="tbadge" :class="[level, { nested: !own }]" viewBox="0 0 16 16" role="img" :aria-label="level">
        <title>{{ level }}</title><path :d="LEVEL_ICONS[level]" />
      </svg>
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
    <ul v-if="open && items.length">
      <template v-for="it in items" :key="it.key">
        <li v-if="'header' in it" class="tree-group" :class="it.header" :style="{ paddingLeft: (depth + 1) * 14 + 6 + 'px' }">
          <button type="button" :aria-expanded="!!found || !collapsed.has(it.header)" :disabled="!!found" @click="toggleGroup(it.header)">
            <svg class="chev" :class="{ open: !!found || !collapsed.has(it.header) }" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
            <svg class="dir" viewBox="0 0 16 16" aria-hidden="true"><path :d="it.header === 'tx' ? 'M3 8h10M9 4l4 4-4 4' : 'M13 8H3M7 4L3 8l4 4'" /></svg>
            <span>{{ it.header === "rx" ? t("Receives") : t("Transmits") }}</span>
            <span class="gcount">{{ it.count }}</span>
            <svg v-if="groupLevel(it.header)" class="tbadge nested" :class="groupLevel(it.header)!" viewBox="0 0 16 16" role="img"
                 :aria-label="groupLevel(it.header)!"><path :d="LEVEL_ICONS[groupLevel(it.header)!]" /></svg>
          </button>
        </li>
        <TreeItem v-else :node="it.node" :depth="it.depth" :group="it.group" :expanded="expanded" :found="found" @toggle="emit('toggle', $event)" />
      </template>
    </ul>
  </li>
</template>
