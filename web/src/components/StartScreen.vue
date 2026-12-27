<script setup lang="ts">
// The screen when no map is open: create, open, a few recent ones, examples.
import { computed, ref } from "vue";
import { actions, store } from "../store";
import { t } from "../i18n";
import { shortDir } from "../paths";
import { DOCS_URL, issueUrl, REPO_URL } from "../links";
import Icon from "./Icon.vue";

const RECENT_LIMIT = 6;
const recent = computed(() => (store.meta?.recent ?? []).filter((r) => r.exists).slice(0, RECENT_LIMIT));
const examples = computed(() => (store.meta?.readonly ? [] : store.meta?.examples ?? []));

const picked = ref<"recent" | "examples" | null>(null);
// Recent files first; with none (and examples to show) the examples open instead
const tab = computed(() => picked.value && (picked.value === "recent" || examples.value.length) ? picked.value
  : recent.value.length || !examples.value.length ? "recent" : "examples");

function openExample(name: string) {
  store.example = name;
  store.dialog = "example";
}
</script>

<template>
  <main class="start">
    <div class="start-col">
      <h1 class="sr-only">mapcan</h1>

      <div class="start-acts">
        <button class="start-act main" :disabled="store.meta?.readonly" @click="store.dialog = 'new'">
          <Icon name="plus" /><b>{{ t("New map") }}</b><span class="d">{{ t("An empty map or a template") }}</span>
        </button>
        <button class="start-act" @click="store.dialog = 'open'">
          <Icon name="folder" /><b>{{ t("Open") }}</b><span class="d">{{ t("A map YAML file") }}</span>
        </button>
        <button class="start-act" :disabled="store.meta?.readonly" @click="store.dialog = 'import'">
          <Icon name="download" /><b>{{ t("Import DBC") }}</b><span class="d">{{ t("Create a map from a DBC file") }}</span>
        </button>
      </div>

      <div class="start-files">
        <div v-if="examples.length" class="start-tabs" role="tablist">
          <button role="tab" :class="{ on: tab === 'recent' }" :aria-selected="tab === 'recent'" @click="picked = 'recent'">{{ t("Recent") }}</button>
          <button role="tab" :class="{ on: tab === 'examples' }" :aria-selected="tab === 'examples'" @click="picked = 'examples'">{{ t("Examples") }}</button>
        </div>
        <h2 v-else class="start-tabs"><span class="on">{{ t("Recent") }}</span></h2>

        <ul v-if="tab === 'recent' && recent.length" class="start-list">
          <li v-for="r in recent" :key="r.path">
            <button :title="r.path" @click="actions.openFile(r.path)">
              <Icon name="file" />
              <span class="nm">{{ r.name }}</span><span class="pt">{{ shortDir(r.dir) }}</span>
            </button>
          </li>
        </ul>
        <div v-else-if="tab === 'recent'" class="start-list start-empty">
          <p>{{ t("No recent files yet.") }}</p>
          <button v-if="examples.length" @click="picked = 'examples'">{{ t("Browse examples") }}</button>
        </div>
        <ul v-else class="start-list">
          <li v-for="e in examples" :key="e.name">
            <button :title="t('Save a copy and open it')" @click="openExample(e.name)">
              <Icon name="file" />
              <span class="nm">{{ e.title }}</span><span class="pt">{{ t("Save a copy and open it") }}</span>
            </button>
          </li>
        </ul>
      </div>

      <p class="start-links">
        <a :href="REPO_URL" target="_blank" rel="noopener">{{ t("mapcan on GitHub") }}</a>
        <a :href="DOCS_URL" target="_blank" rel="noopener">{{ t("Documentation") }}</a>
        <a :href="issueUrl(store.meta)" target="_blank" rel="noopener">{{ t("Report an issue") }}</a>
      </p>
    </div>
  </main>
</template>
