<script setup lang="ts">
// The revision history as a vertical timeline: the newest entry on top, each with its version, date, author (and a
// link to their GitHub) and the list of changes. An entry opens from its version.
import { HISTORY_PATH, txt } from "../model";
import { actions, lang } from "../store";
import { t } from "../i18n";

defineProps<{ entries: any[]; limit?: number }>();
</script>

<template>
  <ol class="timeline">
    <li v-for="(h, i) in limit ? entries.slice(0, limit) : entries" :key="i" class="tl-entry" :class="{ latest: i === 0 }">
      <div class="tl-head">
        <button type="button" class="tl-ver mono" :title="t('Open entry')" @click="actions.select([...HISTORY_PATH, i])">{{ h.version }}</button>
        <span class="tl-date muted">{{ h.date }}</span>
        <span class="tl-who muted">
          {{ h.author }}
          <a v-if="h.github" class="mono" :href="`https://github.com/${h.github}`" target="_blank" rel="noopener">@{{ h.github }}</a>
        </span>
      </div>
      <ul v-if="(h.changes ?? []).length" class="tl-changes">
        <li v-for="(c, k) in h.changes" :key="k">{{ txt(c, lang) }}</li>
      </ul>
    </li>
  </ol>
</template>
