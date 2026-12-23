<script setup lang="ts">
// Outline icons of the top bar and its menus: 16x16, one stroke, currentColor.
defineProps<{ name: string }>();
const PATHS: Record<string, string> = {
  undo: "M5.5 3L2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6",
  redo: "M10.5 3l3 3-3 3M13.5 6H6a3.5 3.5 0 0 0 0 7h4",
  refresh: "M13.5 8A5.5 5.5 0 1 1 11.9 4.1M13.5 2.5v3h-3",
  chev: "M4 6l4 4 4-4",
  branch: "M4.5 5v6M11.5 7a4 4 0 0 1-4 4H6M6 3.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM6 12.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM13 5.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z",
  export: "M8 10V2.5M5 5.2L8 2.5l3 2.7M3 9v3.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9",
  save: "M3 2.5h8l2 2v9a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5zM5.5 2.5v3.5h4V2.5M5.5 13.5V9.5h5v4",
  plus: "M8 3v10M3 8h10",
  lock: "M4.5 7.5h7V13h-7zM6 7.5V5.5a2 2 0 0 1 4 0v2",
  folder: "M2 12.5V4a1 1 0 0 1 1-1h3l1.5 1.8H13a1 1 0 0 1 1 1v6.7a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z",
  close: "M4 4l8 8M12 4l-8 8",
  chevr: "M6 4l4 4-4 4",
  back: "M13 8H3M7 4L3 8l4 4",
  arrow: "M3 8h10M9 4l4 4-4 4",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  up: "M8 13V3M4.5 6.5L8 3l3.5 3.5",
  down: "M8 3v10M4.5 9.5L8 13l3.5-3.5",
  user: "M10.7 5.5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 0 1 5.4 0zM2.8 14c.6-2.6 2.6-4 5.2-4s4.6 1.4 5.2 4",
  check: "M3.5 8.5l3 3 6-7",
  sun: "M10.8 8a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0zM8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1",
  moon: "M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z",
  auto: "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM8 1.8v12.4M8 1.8a6.2 6.2 0 0 1 0 12.4z",
  book: "M3 2.5h6.5a2 2 0 0 1 2 2v9H5a2 2 0 0 1-2-2zM11.5 4.5H13v9h-1.5",
  flag: "M4 14V2.5M4 3h8l-1.8 2.8L12 8.5H4",
  pencil: "M2.5 13.5l.7-3 7.6-7.6a1.4 1.4 0 0 1 2 2l-7.6 7.6zM9.8 3.9l2.3 2.3",
  file: "M4 1.5h5.5L12.5 4.5v10h-8.5zM9.5 1.5v3h3",
  eye: "M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  download: "M8 2v8M4.5 6.5L8 10l3.5-3.5M3 13h10",
  shield: "M8 1.8L3 3.6v4c0 3 2.1 5 5 6.6 2.9-1.6 5-3.6 5-6.6v-4zM5.8 8l1.7 1.7L10.5 6.5",
  warn: "M8 2L1.5 13.5h13zM8 6.5v3M8 11.6v.1",
  ext: "M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5",
  saveas: "M3 3h7l2 2v3M3 3v10h5M11 10.5v4M9 12.5h4",
  compare: "M5 3v10M11 3v10M3 6l2-3 2 3M9 10l2 3 2-3",
  commit: "M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM2 8h3.5M10.5 8H14",
  tag: "M2.5 8.2V3.5h4.7l6 6-4.7 4.7zM5.3 5.5h.01",
  release: "M9 2.5c2.5.2 4 1.8 4.5 4.5L9.5 11l-4.5-4.5zM5 6.5 3 7.5l1.5 1.5M9.5 11l-1 2-1.5-1.5",
  log: "M3 4h10M3 8h10M3 12h6",
  trash: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8",
};
</script>

<template>
  <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path :d="PATHS[name]" /></svg>
</template>
