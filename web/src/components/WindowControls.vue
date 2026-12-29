<script setup lang="ts">
// The buttons of the app window at the end of the top bar, which is its title bar (native.ts), and the edge above the
// bar the window is resized with: the page covers it, so the system does not see the pointer there.
import { t } from "../i18n";
import { appWindow, windowCommand } from "../native";
import Icon from "./Icon.vue";
</script>

<template>
  <div class="window-controls" role="group" :aria-label="t('Window')">
    <button type="button" class="wc" :title="t('Minimize')" :aria-label="t('Minimize')" @click="windowCommand('minimize')"><Icon name="win-min" /></button>
    <button type="button" class="wc" :title="appWindow.maximized ? t('Restore') : t('Maximize')" :aria-label="appWindow.maximized ? t('Restore') : t('Maximize')"
            @click="windowCommand(appWindow.maximized ? 'restore' : 'maximize')"><Icon :name="appWindow.maximized ? 'win-restore' : 'win-max'" /></button>
    <button type="button" class="wc close" :title="t('Close')" :aria-label="t('Close')" @click="windowCommand('close')"><Icon name="close" /></button>
  </div>
  <div v-if="!appWindow.maximized" class="window-edge" @mousedown.left.prevent="windowCommand('resize-top')" />
</template>
