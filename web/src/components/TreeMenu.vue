<script setup lang="ts">
// The menu of a node of the tree (the right button, or the menu key): what is done with the node as a whole.
// The keys inside it are those of every menu (popups.ts).
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { duplicateNode, removeNode, removeSelected, stopReceiving } from "../edit";
import { samePath, type TreeNode } from "../model";
import { store } from "../store";
import { t } from "../i18n";
import Icon from "./Icon.vue";

const props = defineProps<{ node: TreeNode; x: number; y: number }>();
const emit = defineEmits<{ close: [] }>();
const root = ref<HTMLElement | null>(null);
const at = ref({ x: props.x, y: props.y });

/** Under a receiving device the row is a link: the frame itself stays at its sender. */
function stop() {
  const selected = samePath(store.selected, props.node.path) && store.selectedVia === props.node.receiver;
  void (selected ? removeSelected() : stopReceiving(props.node.path, props.node.receiver!));
}

const close = () => emit("close");
const outside = (e: Event) => { if (!root.value?.contains(e.target as Node)) close(); };
onMounted(async () => {
  window.addEventListener("pointerdown", outside, true);
  window.addEventListener("scroll", close, true);
  window.addEventListener("resize", close);
  window.addEventListener("blur", close);
  await nextTick();
  const { width, height } = root.value!.getBoundingClientRect();
  at.value = { x: Math.max(0, Math.min(props.x, window.innerWidth - width)), y: Math.max(0, Math.min(props.y, window.innerHeight - height)) };
  root.value!.querySelector("button")?.focus({ preventScroll: true });
});
onBeforeUnmount(() => {
  window.removeEventListener("pointerdown", outside, true);
  window.removeEventListener("scroll", close, true);
  window.removeEventListener("resize", close);
  window.removeEventListener("blur", close);
});
</script>

<template>
  <div ref="root" class="dropdown context" role="menu" :style="{ left: at.x + 'px', top: at.y + 'px' }"
       @click="close" @dismiss="close" @contextmenu.prevent>
    <button v-if="node.receiver !== undefined" role="menuitem" class="dd-icon" @click="stop"><Icon name="close" />{{ t("Stop receiving") }}</button>
    <template v-else>
      <button role="menuitem" class="dd-icon" @click="duplicateNode(node.path)"><Icon name="copy" />{{ t("Duplicate") }}</button>
      <button role="menuitem" class="dd-icon" @click="removeNode(node.path)"><Icon name="trash" />{{ t("Delete") }}<kbd>Del</kbd></button>
    </template>
  </div>
</template>
