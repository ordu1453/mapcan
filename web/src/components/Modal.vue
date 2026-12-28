<script setup lang="ts">
import Icon from "./Icon.vue";
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { t } from "../i18n";
import { returnTarget } from "../popups";

defineProps<{ title: string; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const root = ref<HTMLElement | null>(null);

const box = ref<HTMLElement | null>(null);
const opener = returnTarget(document.activeElement);

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape" && e.key !== "Tab") return;
  // Only the topmost dialog takes the keys (a question asked over another dialog)
  const all = document.querySelectorAll(".modal-backdrop");
  if (all[all.length - 1] !== root.value) return;
  if (e.key === "Escape") {
    emit("close");
    return;
  }
  // Tab goes round inside the dialog, not to the page under it
  const stops = [...box.value!.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], iframe, [tabindex='0']")]
    .filter((el) => !el.matches(":disabled") && el.offsetParent !== null);
  const [first, last] = [stops[0], stops[stops.length - 1]];
  const at = document.activeElement;
  const inside = box.value!.contains(at) && at !== box.value;
  if (e.shiftKey ? !inside || at === first : !inside && at !== box.value || at === last) {
    e.preventDefault();
    (e.shiftKey ? last : first)?.focus();
  }
}
onMounted(async () => {
  window.addEventListener("keydown", onKey);
  // The dialog may choose the field itself; otherwise its first text field, or the dialog as a whole
  await nextTick();
  if (!root.value || root.value.contains(document.activeElement)) return;
  (box.value?.querySelector<HTMLElement>(".modal-body :is(input:not([type=checkbox], [type=radio], [type=file]), textarea):enabled")
    ?? box.value)?.focus();
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKey);
  // Back to the control that opened the dialog
  if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
});
</script>

<template>
  <!-- A click on the backdrop does not close the dialog: it would lose what was typed in it (Esc and ✕ do) -->
  <div ref="root" class="modal-backdrop">
    <div ref="box" class="modal" :class="{ wide }" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1">
      <header>
        <h3>{{ title }}</h3>
        <slot name="actions" />
        <button class="icon" :title="t('Close (Esc)')" @click="emit('close')"><Icon name="close" /></button>
      </header>
      <div class="modal-body"><slot /></div>
      <footer v-if="$slots.footer" class="modal-foot"><slot name="footer" /></footer>
    </div>
  </div>
</template>
