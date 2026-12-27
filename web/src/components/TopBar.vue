<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { api } from "../api";
import { actions, exportLang, lang, store, updatePopover, yamlLocal } from "../store";
import { docLanguages, N_, t } from "../i18n";
import { DOCS_URL, issueUrl, releaseUrl } from "../links";
import { shortDir } from "../paths";
import BrandMark from "./BrandMark.vue";
import Icon from "./Icon.vue";

const emit = defineEmits<{ preview: [fmt: "html" | "pdf" | "md"]; diff: [] }>();

type Menu = "file" | "export" | "git" | "save" | "update" | "user" | "more";
const menu = ref<Menu | null>(null);
const theme = ref<string>(localStorage.getItem("mapcan-theme") ?? "auto");
const hasMap = computed(() => !!store.state);
const pdfTitle = computed(() => store.pdfTemplates.find((x) => x.name === store.pdfTemplate)?.title ?? "");

function applyTheme() {
  const root = document.documentElement;
  if (theme.value === "auto") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme.value);
  try {
    localStorage.setItem("mapcan-theme", theme.value);
  } catch {
    /* storage is not available */
  }
}
function setTheme(v: string) {
  theme.value = v;
  applyTheme();
}
applyTheme();
const THEMES: Array<[string, string, string]> = [["auto", N_("System"), "auto"], ["light", N_("Light"), "sun"], ["dark", N_("Dark"), "moon"]];

// Export: one row per format. Documents open in the preview (the PDF template is chosen there),
// ↓ on the right downloads right away; the other formats are only downloaded.
interface ExportItem { fmt: string; label: string; hint?: string; preview?: "html" | "pdf" | "md" }
const DOCUMENTS: ExportItem[] = [
  { fmt: "pdf", label: "PDF", preview: "pdf" },
  { fmt: "html", label: "HTML", preview: "html" },
  { fmt: "md", label: "Markdown", preview: "md" },
  { fmt: "xlsx", label: "Excel", hint: ".xlsx" },
];
const DEV: ExportItem[] = [
  { fmt: "dbc", label: "DBC", hint: ".zip" },
  { fmt: "eds", label: "EDS", hint: ".zip" },
  { fmt: "c", label: N_("C code"), hint: ".zip" },
  { fmt: "py", label: N_("Python module"), hint: ".zip" },
];
function downloadUrl(it: ExportItem) {
  const doc = DOCUMENTS.includes(it);
  return api.exportUrl(it.fmt, true, it.fmt === "pdf" ? store.pdfTemplate : undefined, doc ? exportLang(it.fmt) : undefined);
}

// ---- git
const git = computed(() => store.git);
const unsaved = computed(() => !!store.state?.dirty);
const FILE_STATE: Record<string, string> = {
  clean: N_("file is committed"), modified: N_("uncommitted changes"), untracked: N_("file is not tracked by git"),
  ignored: N_("file is excluded by .gitignore"),
};
const gitPending = computed(() => !!git.value?.available && (git.value.file === "modified" || git.value.file === "untracked"));
const remoteLabel = computed(() => git.value?.remote_url?.replace(/^https?:\/\//, "") ?? "");

function gitAction(fn: () => Promise<unknown>) {
  menu.value = null;
  void fn();
}
const gitInit = () => gitAction(() => actions.git(api.gitInit, t("Repository created")));
const gitPull = () => gitAction(() => actions.git(api.gitPull, t("Changes pulled")));
const gitPush = () => gitAction(() => actions.git(api.gitPush, t("Changes pushed")));
const gitFetch = () => void actions.fetchGit(true);

watch(() => [store.state?.session_id, store.state?.dirty, store.meta?.readonly], () => void actions.refreshGit(),
      { immediate: true });
const onFocus = () => void actions.refreshGit();

const initials = computed(() => {
  const n = store.meta?.user.name.trim() ?? "";
  if (!n) return "?";
  return n.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
});

// ---- update: the chip right of "Save" and its popover. The phase says what the popover offers.
type UpdatePhase = "offer" | "downloading" | "ready" | "error" | "ask" | "restarting" | "command" | "manual";
const upd = computed(() => store.update);
const recentFiles = computed(() => (store.meta?.recent ?? []).filter((r) => r.exists).slice(0, 6));
const updPhase = computed<UpdatePhase>(() => {
  const u = store.update;
  if (!u) return "offer";
  if (store.updateRestarting) return "restarting";
  if (store.updateAsk) return "ask";
  if (!u.can_apply) return u.kind === "command" ? "command" : "manual";
  return u.state === "idle" ? "offer" : u.state;
});
const updUnsaved = computed(() => !!store.state?.dirty || yamlLocal.value);
const updPct = computed(() => Math.round((upd.value?.progress ?? 0) * 100));
const updMb = (bytes: number | null | undefined) => Math.round((bytes ?? 0) / (1024 * 1024));
const updLabel = computed(() => {
  switch (updPhase.value) {
    case "downloading": return t("Downloading");
    case "ready": case "ask": return t("Restart");
    case "restarting": return t("Installing…");
    case "error": return t("Update error");
    default: return t("Update {version}", { version: upd.value?.latest ?? "" });
  }
});
const updTitle = computed(() => {
  switch (updPhase.value) {
    case "downloading": return t("Downloading the update: {percent}%", { percent: updPct.value });
    case "ready": case "ask": return t("The update is downloaded: restart to install it");
    case "restarting": return t("Installing the update");
    case "error": return t("The update failed");
    default: return t("mapcan {latest} is available (you have {current}).",
                      { latest: upd.value?.latest ?? "", current: upd.value?.current ?? "" });
  }
});
const updIcon = computed(() => (updPhase.value === "error" ? "warn"
  : updPhase.value === "ready" || updPhase.value === "ask" || updPhase.value === "restarting" ? "refresh" : "download"));
const UPDATE_ERRORS: Record<string, string> = {
  checksum: N_("The checksum of the downloaded file does not match the one in the release."),
  "no-checksum": N_("The release has no checksum for the installer, so it was not downloaded."),
  network: N_("The update could not be downloaded. Check the connection and try again."),
  disk: N_("The file could not be saved to ~/.mapcan/updates. Check the free space and the permissions."),
};
const copied = ref(false);
async function copyCommand() {
  try {
    await navigator.clipboard.writeText(upd.value?.command ?? "");
    copied.value = true;
    window.setTimeout(() => (copied.value = false), 1500);
  } catch {
    /* the clipboard is not available: the command stays selectable */
  }
}
// @click.stop on the buttons that change the popover at once: the clicked button is gone by the time the click reaches
// window, and closeMenu would take it for a click outside
function restartNow() {
  if (updUnsaved.value) store.updateAsk = true;
  else void actions.applyUpdate(null);
}
// The popover opens by itself once per new version (the store raises the flag)
watch(() => updatePopover.open, (open) => {
  if (!open) return;
  updatePopover.open = false;
  menu.value = "update";
});
watch(menu, (m) => {
  if (m !== "update") store.updateAsk = false;
});

async function toggle(m: Menu) {
  menu.value = menu.value === m ? null : m;
  if (menu.value === "git") {
    await actions.refreshGit();
    void actions.fetchGit();          // in the background: the "not pulled" counter gets stale without fetch
  }
}
function closeMenu(e: MouseEvent) {
  if (!(e.target as HTMLElement).closest(".menu")) menu.value = null;
}
onMounted(() => {
  window.addEventListener("click", closeMenu);
  window.addEventListener("focus", onFocus);
});
onBeforeUnmount(() => {
  window.removeEventListener("click", closeMenu);
  window.removeEventListener("focus", onFocus);
});
</script>

<template>
  <header class="topbar">
    <div class="tb-left">
    <!-- The file menu is behind the logo: the version, new, open, recent, save as, close -->
    <div class="menu">
      <button class="brandbtn" :title="`mapcan ${store.meta?.version ?? ''}`" :aria-label="t('File menu')" aria-haspopup="menu"
              :aria-expanded="menu === 'file'" @click.stop="toggle('file')">
        <BrandMark />
        <Icon name="chev" class="chev" />
      </button>
      <div v-if="menu === 'file'" class="dropdown left" @click="menu = null">
        <div class="dd-head">
          <div class="dd-ctx"><b>mapcan</b><span v-if="store.meta?.version" class="sub">v{{ store.meta.version }}</span></div>
          <a v-if="store.meta?.version" class="dd-link" :href="releaseUrl(store.meta.version)" target="_blank" rel="noopener"
             :title="t('What is new in mapcan {version} (GitHub)', { version: store.meta.version })">{{ t("What's new") }}</a>
        </div>
        <button class="dd-icon" :disabled="store.meta?.readonly" @click="store.dialog = 'new'"><Icon name="plus" />{{ t("New map…") }}</button>
        <button class="dd-icon" @click="store.dialog = 'open'"><Icon name="folder" />{{ t("Open…") }}<kbd>Ctrl+O</kbd></button>
        <button class="dd-icon" :disabled="store.meta?.readonly" @click="store.dialog = 'import'"><Icon name="download" />{{ t("Import DBC…") }}</button>
        <template v-if="recentFiles.length">
          <div class="dd-title">{{ t("Recent") }}</div>
          <button v-for="r in recentFiles" :key="r.path" class="dd-icon dd-rec" :title="r.path"
                  @click="actions.openFile(r.path)">
            <Icon name="file" />
            <span class="two"><span class="lb">{{ r.name }}</span><small>{{ shortDir(r.dir) }}</small></span>
          </button>
        </template>
        <div class="dd-sep" />
        <button class="dd-icon" :disabled="!hasMap || !store.state?.dirty || store.state?.readonly" @click="actions.save()"><Icon name="save" />{{ t("Save") }}<kbd>Ctrl+S</kbd></button>
        <button class="dd-icon" :disabled="!hasMap || store.meta?.readonly" @click="store.dialog = 'saveas'"><Icon name="saveas" />{{ t("Save as…") }}<kbd>Ctrl+Shift+S</kbd></button>
        <button class="dd-icon" :disabled="!hasMap" @click="actions.closeFile()"><Icon name="close" />{{ t("Close map") }}</button>
      </div>
    </div>

      <template v-if="hasMap">
      <span class="vsep opt-hist" />
      <span class="ibgroup opt-hist">
        <button class="ib" :title="t('Undo (Ctrl+Z)')" :aria-label="t('Undo (Ctrl+Z)')" :disabled="!store.state?.can_undo || store.busy"
                @click="actions.undo"><Icon name="undo" /></button>
        <button class="ib" :title="t('Redo (Ctrl+Y)')" :aria-label="t('Redo (Ctrl+Y)')" :disabled="!store.state?.can_redo || store.busy"
                @click="actions.redo"><Icon name="redo" /></button>
      </span>

      </template>
    </div>

    <!-- The file and its repository in one pill in the middle -->
    <div class="tb-center">
      <div v-if="hasMap" class="docpill">
        <Icon name="file" class="fileic" />
        <span class="mono nm" :title="store.state?.path">{{ store.state?.file }}</span>
        <span v-if="store.state?.readonly" class="state"><Icon name="eye" class="tiny" /> {{ t("view only") }}</span>
        <span v-else-if="store.state?.dirty" class="state unsaved" :title="t('You have unsaved changes')">{{ t("Not saved") }}</span>
      <span v-if="!store.online" class="tag warn" :title="t('Can\'t reach the mapcan server')">{{ t("offline") }}</span>

        <span class="vsep" />
      <!-- Git: comparing versions of the map and working with the repository -->
      <div class="menu opt-git">
        <button class="pill" :title="git?.available ? t(FILE_STATE[git.file ?? 'clean'])
                  : git?.reason === 'no-repo' ? t('The map folder is not in a git repository') : ''"
                @click.stop="toggle('git')">
          <Icon name="branch" />
          <span class="mono git-name">{{ git?.available && git.branch ? git.branch : "Git" }}</span>
          <Icon v-if="gitPending" name="pencil" class="tiny pending" />
          <span v-if="git?.ahead" class="cnt"><Icon name="up" class="tiny" />{{ git.ahead }}</span>
          <span v-if="git?.behind" class="cnt"><Icon name="down" class="tiny" />{{ git.behind }}</span>
        </button>
        <div v-if="menu === 'git'" class="dropdown git-menu">
          <div v-if="git?.available" class="dd-head">
            <div class="dd-ctx">
              <b>{{ git.branch ?? t("(detached HEAD)") }}</b>
              <span v-if="git.upstream" class="sub mono">{{ git.upstream }}</span>
            </div>
            <div class="sub" :class="{ 'git-warn': gitPending }">{{ t(FILE_STATE[git.file ?? "clean"]) }}</div>
            <div v-if="git.ahead || git.behind" class="sub">
              {{ t("{ahead} to push, {behind} to pull", { ahead: git.ahead ?? 0, behind: git.behind ?? 0 }) }}
            </div>
            <div v-if="git.last" class="sub dd-one" :title="git.last.subject"><span class="mono">{{ git.last.rev }}</span> {{ git.last.subject }}</div>
            <div v-if="store.gitFetching" class="sub">{{ t("Checking the server…") }}</div>
            <div v-else-if="store.gitFetchError" class="sub git-warn dd-one" :title="store.gitFetchError">{{ t("Could not reach the server") }}</div>
          </div>
          <button class="dd-icon" @click="menu = null; emit('diff')"><Icon name="compare" />{{ t("Compare versions…") }}</button>
          <template v-if="git?.available">
            <div v-if="unsaved" class="dd-note">{{ t("Save the map to commit the changes.") }}</div>
            <div class="dd-sep" />
            <button class="dd-icon" :disabled="unsaved || !gitPending || store.busy" @click="menu = null; store.dialog = 'git-commit'"><Icon name="commit" />{{ t("Commit…") }}</button>
            <button class="dd-icon" :disabled="unsaved || !git.last || store.busy" @click="menu = null; store.dialog = 'git-tag'"><Icon name="tag" />{{ t("Create tag…") }}</button>
            <button class="dd-icon" :disabled="store.busy || store.meta?.readonly || !store.state?.resolved"
                    :title="t('A revision history entry, a new document version, a commit and a version tag')"
                    @click="menu = null; store.dialog = 'git-release'"><Icon name="release" />{{ t("Release version…") }}</button>
            <button class="dd-icon" :disabled="!git.last" @click="menu = null; store.dialog = 'git-log'"><Icon name="log" />{{ t("Version log…") }}</button>
            <div class="dd-sep" />
            <template v-if="git.remote">
              <button class="dd-icon" :disabled="unsaved || !git.upstream || store.busy"
                      :title="git.upstream ? '' : t('Branch not pushed to {remote} yet', { remote: git.remote })"
                      @click="gitPull"><Icon name="down" />{{ t("Pull changes") }}<span v-if="git.behind" class="r">{{ git.behind }}</span></button>
              <button class="dd-icon" :disabled="unsaved || !git.last || store.busy" @click="gitPush">
                <Icon name="up" />{{ t("Push to {remote}", { remote: git.remote }) }}<span v-if="git.ahead" class="r">{{ git.ahead }}</span>
              </button>
              <button v-if="git.upstream" class="dd-icon" :disabled="store.gitFetching" @click="gitFetch"><Icon name="refresh" />{{ t("Check the server (fetch)") }}</button>
            </template>
            <button v-else class="dd-icon" :disabled="unsaved || !git.last || store.busy"
                    :title="git.last ? '' : t('Commit the map first')"
                    @click="menu = null; store.dialog = 'gh-publish'"><Icon name="ext" />{{ t("Publish on GitHub…") }}</button>
            <a v-if="git.remote_url" class="dd-icon" :href="git.remote_url" target="_blank" rel="noopener"
               :title="remoteLabel"><Icon name="ext" />{{ t("Open the repository in a browser") }}</a>
          </template>
          <template v-else-if="git?.reason === 'no-repo'">
            <div class="dd-note">{{ t("The map folder is not in a git repository. Create one to track map versions.") }}</div>
            <button class="dd-icon" :disabled="store.busy" @click="gitInit"><Icon name="plus" />{{ t("Create a repository here") }}</button>
          </template>
          <div v-else-if="git?.reason === 'error'" class="dd-note">{{ git.error }}</div>
          <div v-else-if="git" class="dd-note">{{ t("Git not found. Install git to commit and push map versions.") }}</div>
        </div>
      </div>

      <button class="ib opt-refresh" :class="{ attention: store.fileChangedBanner }" :disabled="store.busy"
              :title="t('Refresh: reload the file from disk')" :aria-label="t('Refresh: reload the file from disk')"
              @click="actions.reload()"><Icon name="refresh" /></button>
      </div>
    </div>

    <div class="tb-right">
      <template v-if="hasMap">
      <div class="seg opt-seg" role="group">
        <button :aria-pressed="store.tab === 'editor'" :disabled="!store.state?.data" @click="actions.setTab('editor')">{{ t("Editor") }}</button>
        <button :aria-pressed="store.tab === 'yaml'" @click="actions.setTab('yaml')">YAML</button>
      </div>

      <div class="menu opt-export">
        <button class="ob" :title="t('Export')" @click.stop="toggle('export')">
          <Icon name="export" /><span class="exp-label">{{ t("Export") }}</span><Icon name="chev" class="chev" />
        </button>
        <div v-if="menu === 'export'" class="dropdown export-menu" @click="menu = null">
          <div class="dd-head"><div class="dd-ctx"><b>{{ t("Export") }}</b></div></div>
          <label class="dd-lang" @click.stop>
            {{ t("Language") }}
            <select :value="store.docLang || lang" @change="store.docLang = ($event.target as HTMLSelectElement).value">
              <option v-for="[code, label] in docLanguages(lang)" :key="code" :value="code">{{ t(label) }}</option>
            </select>
          </label>
          <template v-for="[title, items] in ([['', DOCUMENTS], [t('For developers'), DEV]] as const)" :key="title">
            <div v-if="title" class="dd-title">{{ title }}</div>
            <div v-for="it in items" :key="it.fmt" class="dd-row">
              <button v-if="it.preview" class="dd-icon" :title="t('Preview')" @click="emit('preview', it.preview)">
                <Icon name="file" />{{ t(it.label) }}<span class="r">{{ it.fmt === "pdf" ? pdfTitle : "" }}</span>
              </button>
              <a v-else class="dd-icon" :href="downloadUrl(it)"><Icon name="file" />{{ t(it.label) }}<span class="r">{{ it.hint }}</span></a>
              <a class="dd-dl" :href="downloadUrl(it)" :title="t('Download')" :aria-label="t('Download')"><Icon name="download" /></a>
            </div>
          </template>
        </div>
      </div>

      <!-- Save with a second action: save as, close -->
      <span class="split" :class="{ clean: !store.state?.dirty }">
        <button class="primary save"
                :title="store.state?.dirty_files?.length
                  ? t('Save (Ctrl+S): also {files}', { files: store.state.dirty_files.join(', ') }) : t('Save (Ctrl+S)')"
                :disabled="!store.state?.dirty || store.state?.readonly || store.busy"
                @click="actions.save()"><Icon name="save" /><span class="save-label">{{ t("Save") }}</span></button>
        <span class="menu">
          <button class="primary dd" :title="t('Save as…')" :aria-label="t('More saving options')" aria-haspopup="menu" @click.stop="toggle('save')">
            <Icon name="chev" />
          </button>
          <div v-if="menu === 'save'" class="dropdown" @click="menu = null">
            <button class="dd-icon" :disabled="store.meta?.readonly" @click="store.dialog = 'saveas'"><Icon name="saveas" />{{ t("Save as…") }}<kbd>Ctrl+Shift+S</kbd></button>
            <button class="dd-icon" @click="actions.closeFile()"><Icon name="close" />{{ t("Close map") }}</button>
          </div>
        </span>
      </span>
      </template>

    <!-- A newer version: the chip, and a popover with what is new and what to do. Only the icon below 1600px -->
    <div v-if="store.update" class="menu opt-update">
      <button class="pill update" :class="{ ready: updPhase === 'ready' || updPhase === 'ask', err: updPhase === 'error' }"
              :title="updTitle" :aria-label="updTitle" aria-haspopup="dialog" :aria-expanded="menu === 'update'"
              @click.stop="toggle('update')">
        <span v-if="updPhase === 'downloading'" class="ring" :style="{ '--p': upd?.progress ?? 0 }" />
        <Icon v-else :name="updIcon" />
        <span class="upd-label">{{ updLabel }}</span>
        <span v-if="updPhase === 'downloading'" class="pct">{{ updPct }}%</span>
      </button>
      <div v-if="menu === 'update' && upd" class="dropdown update-pop" role="dialog" :aria-label="t('Update')">
        <template v-if="updPhase === 'ask'">
          <div class="up-body">
            <h4>{{ t("There are unsaved changes") }}</h4>
            <p>{{ t("Save {file} before the restart? The editor closes while the update is installed.",
                    { file: store.state?.file ?? "" }) }}</p>
          </div>
          <div class="up-acts">
            <button class="primary" :disabled="store.busy" @click="actions.applyUpdate(true)"><Icon name="save" />{{ t("Save and restart") }}</button>
            <button @click="actions.applyUpdate(false)">{{ t("Without saving") }}</button>
            <button class="link" @click.stop="store.updateAsk = false">{{ t("Cancel") }}</button>
          </div>
        </template>
        <template v-else-if="updPhase === 'downloading'">
          <div class="up-body">
            <h4>{{ t("Downloading {version} in the background", { version: upd.latest ?? "" }) }}</h4>
            <div class="up-row"><span class="num">{{ t("{done} of {total} MB", { done: updMb((upd.size ?? 0) * upd.progress), total: updMb(upd.size) }) }}</span>
              <span>{{ t("you can keep working") }}</span></div>
            <div class="bar"><i :style="{ '--p': upd.progress }" /></div>
          </div>
          <div class="up-acts"><button @click="actions.cancelUpdate()">{{ t("Cancel") }}</button></div>
        </template>
        <template v-else-if="updPhase === 'ready'">
          <div class="up-body">
            <h4>{{ t("Version {version} is downloaded", { version: upd.latest ?? "" }) }}</h4>
            <div class="up-row"><Icon name="shield" />{{ t("The checksum matches") }}</div>
            <p>{{ t("It is installed when you restart. The saved file stays in ~/.mapcan/updates, so you can restart later.") }}</p>
          </div>
          <div class="up-acts">
            <button class="primary" @click.stop="restartNow"><Icon name="refresh" />{{ t("Restart now") }}</button>
            <button @click="menu = null">{{ t("Not now") }}</button>
          </div>
        </template>
        <template v-else-if="updPhase === 'restarting'">
          <div class="up-body">
            <h4>{{ t("Installing {version}", { version: upd.latest ?? "" }) }}</h4>
            <p>{{ t("The window closes and opens again by itself. Your settings and files in ~/.mapcan are not touched.") }}</p>
          </div>
        </template>
        <template v-else-if="updPhase === 'error'">
          <div class="up-body">
            <h4>{{ t("The file was not run") }}</h4>
            <p>{{ t(UPDATE_ERRORS[upd.error ?? "network"] ?? UPDATE_ERRORS.network) }} {{ t("You still have {current}.", { current: upd.current }) }}</p>
          </div>
          <div class="up-acts">
            <button @click="actions.startUpdate()"><Icon name="refresh" />{{ t("Try again") }}</button>
            <a :href="upd.url" target="_blank" rel="noopener"><Icon name="ext" />{{ t("Release page") }}</a>
          </div>
        </template>
        <template v-else>
          <div class="up-body">
            <div class="up-head">
              <h4>{{ t("Version {version}", { version: upd.latest ?? "" }) }}</h4>
              <div class="up-meta">
                <span>{{ t("you have {current}", { current: upd.current }) }}</span>
                <span v-if="updPhase === 'offer' && upd.size">{{ t("{size} MB", { size: updMb(upd.size) }) }}</span>
                <span v-if="updPhase === 'command'">{{ t("installed with pipx or pip") }}</span>
              </div>
            </div>
            <template v-if="updPhase === 'command'">
              <p>{{ t("Update with this command in a terminal, then restart the editor.") }}</p>
              <div class="cmd"><code>{{ upd.command }}</code><button @click="copyCommand">{{ copied ? t("Copied") : t("Copy") }}</button></div>
            </template>
            <p v-else-if="updPhase === 'manual'">{{ t("Download the new version from the release page and replace this one.") }}</p>
          </div>
          <div class="up-acts">
            <button v-if="updPhase === 'offer'" class="primary" @click="actions.startUpdate()"><Icon name="download" />{{ t("Download and update") }}</button>
            <a :href="upd.url" target="_blank" rel="noopener"><Icon name="ext" />{{ t("What's new") }}</a>
            <button v-if="updPhase === 'offer'" @click="menu = null">{{ t("Later") }}</button>
            <button class="link" @click="actions.skipUpdate()">{{ t("Skip this version") }}</button>
          </div>
        </template>
      </div>
    </div>

    <!-- Profile and theme, documentation and a report -->
    <div class="menu opt-user">
      <button class="avatar-btn" :class="{ empty: !store.meta?.user.name }"
              :title="store.meta?.user.name ? t('Profile: {name}', { name: store.meta.user.name + (store.meta.user.github ? ' (@' + store.meta.user.github + ')' : '') }) : t('Fill in your author profile')"
              :aria-label="t('Profile')" aria-haspopup="menu" @click.stop="toggle('user')">
        <span class="avatar">{{ initials }}</span><Icon name="chev" class="chev" />
      </button>
      <div v-if="menu === 'user'" class="dropdown user-menu" @click="menu = null">
        <button class="dd-head who" @click="store.dialog = 'profile'">
          <span class="avatar big">{{ initials }}</span>
          <span class="who-text">
            <b>{{ store.meta?.user.name || t("Profile") }}</b>
            <span class="muted">{{ store.meta?.user.name ? (store.meta.user.github ? "@" + store.meta.user.github : t("Author profile")) : t("Fill in your author profile") }}</span>
          </span>
        </button>
        <div class="dd-title">{{ t("Theme") }}</div>
        <button v-for="[v, label, icon] in THEMES" :key="v" class="dd-icon radio" :class="{ on: theme === v }" role="menuitemradio"
                :aria-checked="theme === v" @click.stop="setTheme(v)">
          <Icon :name="theme === v ? 'check' : icon" />{{ t(label) }}
        </button>
        <div class="dd-sep" />
        <a class="dd-icon" :href="DOCS_URL" target="_blank" rel="noopener"><Icon name="book" />{{ t("Documentation") }}</a>
        <a class="dd-icon" :href="issueUrl(store.meta)" target="_blank" rel="noopener"
           :title="t('A new issue on GitHub with the versions of mapcan, the system and the browser; the map is not sent')">
          <Icon name="flag" />{{ t("Report an issue") }}</a>
      </div>
    </div>

    <!-- A narrow bar: what does not fit moves here -->
    <div v-if="hasMap" class="menu more">
      <button class="ib" :title="t('More')" :aria-label="t('More')" aria-haspopup="menu" @click.stop="toggle('more')"><Icon name="more" /></button>
      <div v-if="menu === 'more'" class="dropdown" @click="menu = null">
        <button class="dd-icon" :disabled="!store.state?.can_undo || store.busy" @click="actions.undo"><Icon name="undo" />{{ t("Undo (Ctrl+Z)") }}</button>
        <button class="dd-icon" :disabled="!store.state?.can_redo || store.busy" @click="actions.redo"><Icon name="redo" />{{ t("Redo (Ctrl+Y)") }}</button>
        <button class="dd-icon" :disabled="store.busy" @click="actions.reload()"><Icon name="refresh" />{{ t("Refresh: reload the file from disk") }}</button>
        <div class="dd-sep" />
        <button class="dd-icon radio" :class="{ on: store.tab === 'editor' }" :disabled="!store.state?.data" @click="actions.setTab('editor')">
          <Icon v-if="store.tab === 'editor'" name="check" /><span v-else class="gap" />{{ t("Editor") }}</button>
        <button class="dd-icon radio" :class="{ on: store.tab === 'yaml' }" @click="actions.setTab('yaml')">
          <Icon v-if="store.tab === 'yaml'" name="check" /><span v-else class="gap" />YAML</button>
        <div class="dd-sep" />
        <button class="dd-icon" @click.stop="menu = null; toggle('git')"><Icon name="branch" />Git</button>
        <button class="dd-icon" @click.stop="menu = null; toggle('export')"><Icon name="export" />{{ t("Export") }}</button>
        <button class="dd-icon" @click.stop="menu = null; toggle('user')"><Icon name="user" />{{ t("Profile") }}</button>
      </div>
    </div>
    </div>
  </header>
</template>
