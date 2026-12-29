<script setup lang="ts">
// Tree "document → history; bus → device → frame → signal → flag" with search by name, ID and description.
import { computed, nextTick, provide, ref, watch } from "vue";
import { pathKey, searchTree, type TreeNode } from "../model";
import { store, tree } from "../store";
import TreeItem from "./TreeItem.vue";
import TreeMenu from "./TreeMenu.vue";
import { t } from "../i18n";

const query = ref("");
const expanded = ref(new Set<string>(["document", "buses/0"]));

/** What the search finds; null without a query. */
const found = computed(() => searchTree(tree.value, query.value));

const roots = computed(() => (found.value ? tree.value.filter((n) => found.value!.visible.has(n.key)) : tree.value));
const count = computed(() => (found.value ? found.value.matched.size : null));

function toggle(key: string) {
  const s = new Set(expanded.value);
  if (s.has(key)) s.delete(key);
  else s.add(key);
  expanded.value = s;
}

// The menu of a node: at the pointer, or at the name when it is opened from the keyboard
const menu = ref<{ node: TreeNode; x: number; y: number; back: HTMLElement | null } | null>(null);
provide("tree-menu", computed(() => menu.value?.node.key ?? null));
function openMenu(node: TreeNode, e: MouseEvent) {
  menu.value = null;
  // A frame sent for another device is edited where it is described
  if (store.state?.readonly || !["bus", "device", "frame"].includes(node.kind) || node.sender !== undefined) return;
  const back = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(".node-link");
  void nextTick(() => { menu.value = { node, x: e.clientX, y: e.clientY, back }; });
}
function closeMenu() {
  menu.value?.back?.focus({ preventScroll: true });
  menu.value = null;
}

// Expand the ancestors of the selected node (going here from diagnostics, Diff etc.) and scroll to it.
watch(
  () => store.selected,
  async (p) => {
    // A link to a frame of another device is selected by the path of the original, but the tree stays as it is:
    // the device the frame is described at does not open (its frames would appear all at once).
    if (store.selectedVia || store.selectedSender) {
      await nextTick();
      document.querySelector(".tree-row.selected")?.scrollIntoView({ block: "nearest" });
      return;
    }
    const s = new Set(expanded.value);
    for (let n = 1; n < p.length; n++) s.add(pathKey(p.slice(0, n)));
    expanded.value = s;
    await nextTick();
    // A frame selected through a link: scroll to the link
    (document.querySelector(".tree-row.selected")
      ?? document.querySelector(`.tree-row[data-key="${CSS.escape(pathKey(p))}"]`))?.scrollIntoView({ block: "nearest" });
  },
);
</script>

<template>
  <aside class="tree-panel">
    <div class="tree-search">
      <input v-model="query" type="search" :placeholder="t('Search: name, 0x196, description…')" />
      <span v-if="count !== null" class="muted" role="status">{{ count ? t("{n} found", { n: count }) : t("no matches") }}</span>
    </div>
    <ul class="tree">
      <TreeItem v-for="n in roots" :key="n.key" :node="n" :depth="0" :expanded="expanded" :found="found" @toggle="toggle" @menu="openMenu" />
    </ul>
    <TreeMenu v-if="menu" :key="menu.node.key" :node="menu.node" :x="menu.x" :y="menu.y" @close="closeMenu" />
  </aside>
</template>
