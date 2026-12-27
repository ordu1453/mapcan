<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { hex, rangeLabel } from "../bits";
import Icon from "./Icon.vue";
import SepText from "./SepText.vue";
import { addBus, addDevice, addDeviceInFile, addFrame, addRevision, addSdo, addSignal, canRename, duplicateNode, receiveFrame, removeNode, removeSelected,
  renameNode, stopReceiving } from "../edit";
import { applies, CANOPEN_DLC, describe, encodingChangeOps, fieldHelp, FORMS, isRequired, optionsOf, parseInteger, ParseError,
  placeholderOf, UI_HELP, type FieldDef, type FormContext, type FormKind } from "@mapcan/forms";
import { canonicalPath, deviceLabel, displayName, getAt, HISTORY_PATH, isCanopen, namedTable, nodeKind, OBJECTS, ownerPath, pathKey, samePath,
  startsWith, txt, type Data } from "../model";
import { goUp, openNode } from "../nav";
import { actions, askUser, includedPath, lang, resolvedFrames, selectedFramePath, selectedResolvedFrame, store, toast,
  viewData } from "../store";
import type { Diagnostic, Op, Path, ResolvedFrame } from "../types";
import BitGrid from "./BitGrid.vue";
import SdoFrame from "./SdoFrame.vue";
import DocumentRequisites from "./DocumentRequisites.vue";
import FieldInput from "./FieldInput.vue";
import FlagsTable from "./FlagsTable.vue";
import HelpTip from "./HelpTip.vue";
import HistoryEditor from "./HistoryEditor.vue";
import InlineRename from "./InlineRename.vue";
import StructureImport from "./StructureImport.vue";
import StructureNavigation from "./StructureNavigation.vue";
import StructuresPanel from "./StructuresPanel.vue";
import { effectiveStructure, structureNames, structureOwner as valueOwner } from "../structures";
import ObjectsTable from "./ObjectsTable.vue";
import RevisionTimeline from "./RevisionTimeline.vue";
import { dictionary, kindOf, objectTypeOps, objectValue, SDO_FUNCTIONS, sdoEnabled, withSdo } from "../od";
import ValueTable from "./ValueTable.vue";
import { t } from "../i18n";


const path = computed<Path>(() => store.selected);
const kind = computed(() => nodeKind(path.value));
// Together with the included files (include): their nodes are edited here, the edits go to their own file
const data = computed(() => viewData.value);
const node = computed(() => getAt(data.value, kind.value === "document" ? ["document"] : path.value));
const structureOwner = computed<Path | null>(() => {
  if (kind.value === "bus" || kind.value === "device") return path.value;
  if (["objects", "object", "od_entry"].includes(kind.value)) return path.value.slice(0, path.value.indexOf("objects"));
  return null;
});
const activeStructure = ref("");
watch(() => pathKey(path.value), () => { activeStructure.value = ""; });
async function selectStructure(name: string) {
  const owner = structureOwner.value;
  if (!owner) return;
  if (name === "objects") { activeStructure.value = ""; await actions.select([...owner, OBJECTS]); }
  else { await actions.select(owner); activeStructure.value = name; }
}
const boundStructure = computed(() => typeof node.value?.values === "string" && node.value.values.startsWith("structure:")
  ? node.value.values.slice(10) : "");
const valueStructures = computed(() => ["signal", "flag"].includes(kind.value)
  ? structureNames(data.value, valueOwner(path.value)).filter((name) => kind.value !== "flag"
    || effectiveStructure(data.value, valueOwner(path.value), name)?.kind !== "bitmask") : []);
const structureValues = computed(() => boundStructure.value
  ? effectiveStructure(data.value, valueOwner(path.value), boundStructure.value)?.values ?? {} : {});
/** Structures a signal or a flag can take its values from, for the "Import from structure" button. */
const structureOptions = computed(() => valueStructures.value.map((name) => ({ name,
  title: effectiveStructure(data.value, valueOwner(path.value), name)?.title || name })));
/** Bind the signal or flag to a structure (its values come from there); "" gives it its own values again. */
async function bindStructure(name: string) {
  const ops: Op[] = [{ op: "set", path: [...path.value, "values"], value: name ? `structure:${name}` : null }];
  if (name) {
    const owner = valueOwner(path.value);
    const structure = effectiveStructure(data.value, owner, name);
    const ownStructure = getAt(data.value, [...owner, "structures", name]);
    const busStructure = getAt(data.value, [...owner.slice(0, 2), "structures", name]);
    if (!ownStructure && (!busStructure || busStructure.enabled === false)) {
      ops.unshift({ op: "set", path: [...owner, "structures", name], value: { kind: structure?.kind ?? "enum", values: {} } });
    }
    if (kind.value === "signal") {
      const encoding = structure?.kind === "bitmask" ? "bitfield" : "enum";
      ops.push(...encodingChangeOps(path.value, node.value, encoding));
      ops.push({ op: "set", path: [...path.value, "encoding"], value: encoding });
      if (node.value?.flags) ops.push({ op: "set", path: [...path.value, "flags"], value: null });
      // Encoding defaults may clear values; keep the selected reference last.
      ops.push({ op: "set", path: [...path.value, "values"], value: `structure:${name}` });
    }
  }
  await actions.apply(ops);
}
const includedFile = computed(() => includedPath(path.value));
const fileMenu = ref(false);
const closeFileMenu = () => { fileMenu.value = false; };
onMounted(() => window.addEventListener("click", closeFileMenu));
onBeforeUnmount(() => window.removeEventListener("click", closeFileMenu));
// bus.frame.signal.flag: how dashboards, plots and logs refer to the node (docs/format.md)
const refPath = computed(() => canonicalPath(data.value, path.value));

async function copyRefPath() {
  const text = refPath.value;
  try {
    await navigator.clipboard.writeText(text!);
    toast(t("Copied {path}", { path: text }), "info");
  } catch {
    toast(t("Could not copy to the clipboard"));
  }
}
const readonly = computed(() => !!store.state?.readonly);
const diags = computed(() => store.state?.diagnostics ?? []);
// A signal of a CANopen frame is a dictionary object (CiA 301): the editor calls it so (#151)
const canopen = computed(() => path.value[0] === "buses" && isCanopen(getAt(data.value, path.value.slice(0, 2))));

// What the form's conditions know about the node (see FormContext in packages/forms/src/spec.ts)
const formCtx = computed<FormContext>(() => {
  const s = kind.value === "signal" ? rsignal.value : null;
  const bus = path.value[0] === "buses" ? getAt(data.value, path.value.slice(0, 2)) : null;
  const frame = kind.value === "frame" ? rframe.value : undefined;
  const form = FORMS[kind.value as FormKind] ?? [];
  return {
    values: Object.fromEntries(form.flatMap((sec) => sec.fields).map((f) => [f.key, fieldValue(f)])),
    protocol: bus ? bus.protocol ?? "canopen" : "",
    fd: !!bus?.fd,
    busBrs: typeof bus?.brs === "boolean" ? bus.brs : null,
    owner: kind.value === "frame" && path.value[2] === "devices"
      ? getAt(data.value, path.value.slice(0, 4))?.name ?? frame?.device ?? null : null,
    devices: (bus?.devices ?? []).filter((d: any) => d?.name)
      .map((d: any) => ({ name: d.name, label: deviceLabel(d, lang.value) })),
    signalEncoding: s?.encoding ?? null,
    bitLength: s?.bit_length ?? null,
    // The selector may be a field of another bit field; the bit field of the selector is not switched itself
    hasSelector: !!s && !!rframe.value?.signals.some((x) => !samePath(x.path, s.path)
      && (x.multiplexer || x.flags.some((f) => f.multiplexer))) && !s.flags.some((f) => f.multiplexer),
    frames: kind.value === "device" ? node.value?.frames ?? [] : undefined,
    hasHistory: kind.value === "document" && (node.value?.history ?? []).length > 0,
  };
});
// Sections of the form with the fields that apply. A field with a value, an error or a warning is shown even if it
// does not apply to the node's type or protocol, otherwise the problem could not be found. Position and
// transmission fields have their own controls above the form.
// Controls of the editor itself in a section: the signal's position, the frame's transmission
const customOf = (title: string | undefined) =>
  kind.value === "signal" && title === "Position" ? "position" as const
    : kind.value === "frame" && title === "Timing" ? "transmission" as const : null;
const sections = computed(() => (FORMS[kind.value as FormKind] ?? [])
  .filter((sec) => !isSdoFrame.value || sec.title === "Routing")
  .map((sec) => ({
    title: sec.title,
    custom: customOf(sec.title),
    fields: sec.fields
      .filter((f) => !(kind.value === "object" && kindOf(node.value) !== "var"
        && ["data_type", "default", "source", "unit"].includes(f.key)))
      .filter((f) => !f.layout && (applies(f, formCtx.value) || fieldValue(f) != null
        || fieldDiags(f).some((d) => d.level !== "info")))
      .map((f) => ({ ...f, help: fieldHelp(kind.value as FormKind, f), isRequired: isRequired(f, formCtx.value),
        shownOptions: optionsOf(f, formCtx.value).filter(([v]) => f.key !== "data_type" || !["array", "record"].includes(String(v))) })),
  }))
  .filter((sec) => sec.fields.length || (sec.custom === "position" ? !!rsignal.value : !!sec.custom)));
const fields = computed(() => sections.value.flatMap((sec) => sec.fields));
// The receiving device a frame of another device is shown under
const viaLabel = computed(() =>
  formCtx.value.devices.find((d) => d.name === store.selectedVia)?.label ?? store.selectedVia);
const hasRequired = computed(() => fields.value.some((f) => f.isRequired));

function fieldValue(def: FieldDef) {
  // An array or a record shows its kind as the data type of the object
  if (kind.value === "object" && def.key === "data_type" && kindOf(node.value) !== "var") return kindOf(node.value);
  return getAt(node.value, def.key.split("."));
}

function shownValue(def: FieldDef) {
  return fieldValue(def);
}

function fieldPath(def: FieldDef): Path {
  return [...path.value, ...def.key.split(".")];
}

function fieldDiags(def: FieldDef) {
  const p = fieldPath(def);
  return diags.value.filter((d) => startsWith(d.node, p));
}

function placeholderFor(def: FieldDef): string {
  // The computed CAN ID of the frame is known here
  if (kind.value === "frame" && def.key === "id" && rframe.value) {
    return hex(rframe.value.can_id, rframe.value.extended ? 8 : 3) + " " + t("(computed)");
  }
  return placeholderOf(def, formCtx.value);
}

function commit(def: FieldDef, value: unknown, at?: Path) {
  // The selection moved before the field lost focus: the value goes to the node the field belongs to
  const owner = at ? at.slice(0, at.length - def.key.split(".").length) : null;
  if (owner && !samePath(owner, path.value)) {
    if (def.key === "name") void renameNode(owner, String(value ?? "")).then((err) => { if (err) toast(err); });
    else void actions.apply([{ op: "set", path: at!, value }]);
    return;
  }
  // The name goes through renameNode: a check that it is free, and the frames' receivers updated when a device is renamed
  if (def.key === "name" && canRename(path.value)) {
    void renameNode(path.value, String(value ?? "")).then((err) => { if (err) toast(err); });
    return;
  }
  // A dictionary object becomes a variable or an object of entries; its value is a number unless it is a string
  // An edit of the dictionary carries over to the object of the SDO frames of the devices
  const busPath = path.value.slice(0, 2);
  const dict = (ops: Op[]) => (kind.value === "object" || kind.value === "od_entry" ? (d: Data) => withSdo(d, busPath, ops) : ops);
  if (kind.value === "object" && def.key === "data_type") {
    void actions.apply(dict(objectTypeOps(path.value, node.value ?? {}, String(value ?? ""))));
    return;
  }
  if ((kind.value === "object" || kind.value === "od_entry") && def.key === "default") value = objectValue(value, node.value?.data_type);
  // Changing the CANopen type: a written length not allowed for the new type is removed, the type's length applies
  const allowed = kind.value === "frame" && def.key === "canopen" ? CANOPEN_DLC[String(value ?? "")] : undefined;
  const length = node.value?.length;
  // encoding is required for an SDO value: a new value is created with encoding: number right away
  // Without an identifier an SDO exchange has no value: the value mapping is removed as a whole
  if (kind.value === "sdo" && def.key === "value.name" && (node.value?.value == null || !value)) {
    if (value) void actions.apply([{ op: "set", path: [...path.value, "value"], value: { name: value, encoding: "number", bit_length: 32 } }]);
    else if (node.value?.value != null) void actions.apply([{ op: "remove", path: [...path.value, "value"] }]);
    return;
  }
  // A new encoding starts with its defaults: the fields of the former one are removed in the same step
  if (kind.value === "signal" && def.key === "encoding" && value && value !== node.value?.encoding) {
    void actions.apply(encodingChangeOps(path.value, node.value ?? {}, String(value)));
    return;
  }
  // A device named as the sender does not receive the frame: it leaves the receivers
  const rec = node.value?.receivers;
  const leaves = kind.value === "frame" && def.key === "sender" && Array.isArray(rec) && rec.includes(value);
  const rest = leaves ? rec.filter((r: unknown) => r !== value) : [];
  void actions.apply(dict([{ op: "set", path: [...path.value, ...def.key.split(".")], value },
    ...(allowed && length != null && !allowed.includes(length) ? [{ op: "remove" as const, path: [...path.value, "length"] }] : []),
    ...(leaves ? [rest.length ? { op: "set" as const, path: [...path.value, "receivers"], value: rest }
      : { op: "remove" as const, path: [...path.value, "receivers"] }] : [])]));
}

// The heading has the title for people (with the abbreviation for a device) and the identifier; each part is edited with a double click
const renaming = ref<"name" | "short" | "title" | null>(null);
const nodeTitle = computed(() => (["bus", "device", "frame", "signal"].includes(kind.value) ? txt(node.value?.title, lang.value) : ""));
watch(() => pathKey(path.value), () => { renaming.value = null; });

// Keys whose messages are shown at the form's fields and in the tables (values, flags, position, transmission)
const SHOWN_ELSEWHERE = ["values", "flags", "start_bit", "bit_length", "byte", "bit", "byte_length",
  "trigger", "cycle_ms", "signals", "frames", "devices", "sdo", "history"];

/** Messages of the node not shown at any field: on the node itself or on a field that is not in the form. */
const ownDiags = computed(() => {
  const shown = new Set([...fields.value.map((f) => f.key.split(".")[0]), ...SHOWN_ELSEWHERE]);
  const n = path.value.length;
  return diags.value.filter((d) => {
    if (d.level === "info") return false;
    if (kind.value === "document" && d.node.length === 0) return true;
    if (samePath(d.node, path.value)) return !layoutDiags.value.includes(d);
    return samePath(ownerPath(d.node), path.value) && !shown.has(String(d.node[n]));
  });
});

// ------------------------------------------------------------------ breadcrumbs

const crumbs = computed(() => {
  const out: Array<{ label: string; path: Path }> = [];
  // The path stops above the node in the heading; the object dictionary is a tab of its owner, so it shares its heading
  const p = kind.value === "objects" ? path.value.slice(0, -1) : path.value;
  for (let n = 2; n < p.length; n++) {
    const sub = p.slice(0, n);
    const k = nodeKind(sub);
    if (k === "unknown" || k === "document") continue;
    const nd = getAt(data.value, sub);
    const label = k === "history" ? t("Revision history") : k === "revision" ? nd?.version : k === "objects" ? t("Objects")
      : ["bus", "device", "frame", "signal"].includes(k) ? displayName(nd, lang.value) : nd?.name;
    out.push({ label, path: sub });
  }
  return out;
});

// ------------------------------------------------------------------ frame

const rframe = computed(() => selectedResolvedFrame.value);
const framePath = computed(() => selectedFramePath.value);
const frameData = computed(() => (framePath.value ? getAt(data.value, framePath.value) : null));
const isSdoFrame = computed(() => canopen.value && ["sdo_rx", "sdo_tx"].includes(frameData.value?.canopen));

// A signal of an SDO frame that mapcan lays out itself, selected in the layout or the list: shown, not edited. The
// values of the object (bytes 1..3) are the objects of the device's dictionary, each a link to its object.
const synthName = ref<string | null>(null);

// The bit map is a grid (edited by dragging) or a ribbon (how signals cross bytes); the choice is remembered
const LAYOUT_VIEW_KEY = "mapcan-layout-view";
const layoutView = ref<"grid" | "ribbon">((() => {
  try { return localStorage.getItem(LAYOUT_VIEW_KEY) === "ribbon" ? "ribbon" : "grid"; } catch { return "grid"; }
})());
function setLayoutView(v: "grid" | "ribbon") {
  layoutView.value = v;
  try { localStorage.setItem(LAYOUT_VIEW_KEY, v); } catch { /* storage may be blocked: the choice just is not kept */ }
}
const freeBits = computed(() => {
  const f = rframe.value;
  return f ? f.length * 8 - new Set(f.signals.flatMap((s) => s.occupied)).size : 0;
});
watch(() => pathKey(path.value), () => { synthName.value = null; });
const synthSignal = computed(() =>
  (kind.value === "frame" && synthName.value ? rframe.value?.signals.find((s) => s.synthetic && s.name === synthName.value) ?? null : null));
const synthDict = computed(() => {
  const fp = framePath.value;
  if (!fp) return [];
  return dictionary(data.value, fp.slice(0, 2), fp[2] === "devices" ? fp.slice(0, 4) : null);
});
const synthValues = computed(() => {
  const s = synthSignal.value;
  if (!s) return [];
  return s.values.map((v) => {
    if (s.name !== "sdo_object") return { ...v, raw: hex(v.value, 2), od: "", target: null as Path | null };
    const index = v.value & 0xffff;
    const sub = v.value >> 16;
    const row = synthDict.value.find((r) => r.index === index);
    const ei = row && Array.isArray(row.obj?.entries) ? row.obj.entries.findIndex((e: any) => e?.subindex === sub) : -1;
    return { ...v, raw: hex(v.value, 6), od: `${hex(index, 4)}:${hex(sub, 2).slice(2)}`,
      target: row ? (ei >= 0 ? [...row.path, "entries", ei] : row.path) : null };
  });
});

const muxValue = computed({
  get: () => (framePath.value ? store.muxView[pathKey(framePath.value)] ?? null : null),
  set: (v: number | null) => {
    if (framePath.value) store.muxView[pathKey(framePath.value)] = v;
  },
});

// Transmission mode: with a cycle_ms period cyclic (with trigger: event also on event), otherwise trigger
const txMode = computed(() => (node.value?.cycle_ms != null
  ? (node.value?.trigger === "event" ? "cyclic_event" : "cyclic") : node.value?.trigger ?? ""));
const txCyclic = computed(() => txMode.value === "cyclic" || txMode.value === "cyclic_event");
const txCycle = computed(() => node.value?.cycle_ms ?? null);

function setMode(e: Event) {
  const m = (e.target as HTMLSelectElement).value;
  const p = path.value;
  const ops = [];
  const cyclic = m === "cyclic" || m === "cyclic_event";
  const trigger = m === "cyclic_event" ? "event" : cyclic ? "" : m;
  if (!cyclic && node.value?.cycle_ms != null) ops.push({ op: "remove" as const, path: [...p, "cycle_ms"] });
  if (!trigger && node.value?.trigger != null) ops.push({ op: "remove" as const, path: [...p, "trigger"] });
  if (cyclic) ops.push({ op: "set" as const, path: [...p, "cycle_ms"], value: txCycle.value ?? 100 });
  if (trigger) ops.push({ op: "set" as const, path: [...p, "trigger"], value: trigger });
  void actions.apply(ops);
}

// Errors of number input in the position and period fields; reset when going to another node
const MAX_FRAME_BITS = 64 * 8;
const inputErrors = ref<Record<string, string>>({});
watch(() => pathKey(path.value), () => { inputErrors.value = {}; });

/** An integer from an input in the range [min, max]; on error shows a message, puts the previous value back and gives null. */
function readInt(e: Event, key: string, min: number, max: number, old: number | null | undefined): number | null {
  const el = e.target as HTMLInputElement;
  let msg = "";
  let n: number | null = null;
  try {
    n = parseInteger(el.value);
    if (n < min || n > max) msg = t("“{raw}” must be between {min} and {max}", { raw: el.value.trim(), min, max });
  } catch (err) {
    msg = err instanceof ParseError ? err.message : String(err);
  }
  inputErrors.value = { ...inputErrors.value, [key]: msg };
  if (!msg) return n;
  el.value = old == null ? "" : String(old);
  return null;
}

// Messages about the transmission mode: on the period field if it is visible, otherwise on the mode select
const txDiags = computed(() =>
  kind.value === "frame"
    ? diags.value.filter((d) => startsWith(d.node, [...path.value, "trigger"]) || startsWith(d.node, [...path.value, "cycle_ms"]))
    : [],
);

function setCycle(e: Event) {
  const n = readInt(e, "cycle_ms", 1, 2 ** 31 - 1, txCycle.value);
  if (n === null) return;
  void actions.apply([{ op: "set", path: [...path.value, "cycle_ms"], value: n }]);
}

// An RX frame of a device may be a frame that is already described at its sender: it can be picked instead of the own copy
const rxSources = computed(() => {
  const f = rframe.value;
  if (kind.value !== "frame" || !f?.device || f.direction !== "rx") return [];
  return (store.state?.resolved?.frames ?? [])
    .filter((o) => o.path[1] === path.value[1] && o.sender && o.sender !== f.device && o.device !== f.device)
    // Frames with the same CAN ID first: most likely that is the frame described twice
    .sort((a, b) => Number(b.can_id === f.can_id) - Number(a.can_id === f.can_id)
      || a.sender!.localeCompare(b.sender!) || a.name.localeCompare(b.name))
    .map((o) => ({
      key: pathKey(o.path), path: o.path,
      label: `${o.sender} · ${o.name}` + (o.can_id != null ? ` (${hex(o.can_id, o.extended ? 8 : 3)})` : ""),
    }));
});

/** The original frame for an rx-duplicate message: the same CAN ID, described at the sender. */
const rxTwin = computed(() => {
  const f = rframe.value;
  if (!f || f.can_id == null) return null;
  return rxSources.value.find((o) => resolvedFrames.value.get(o.key)?.can_id === f.can_id) ?? null;
});

function setSource(e: Event) {
  const el = e.target as HTMLSelectElement;
  const src = rxSources.value.find((o) => o.key === el.value);
  el.value = "";
  if (src) void receiveFrame(path.value, src.path);
}

// ------------------------------------------------------------------ Esc: up to the node above

// Esc in a signal, a flag or an SDO exchange goes back to its frame (a flag to its signal), in a dictionary object to
// its dictionary (an entry to its object), as a breadcrumb does.
// A field being typed in is written first (it loses focus); Esc handled by a dialog, the help, a list of units or
// a drag of the bit layout does not leave the node.
const root = ref<HTMLElement | null>(null);
function onEscape(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented || !["signal", "flag", "sdo", "object", "od_entry"].includes(kind.value)) return;
  if (document.querySelector(".modal-backdrop") || !root.value?.offsetParent) return;
  const target = e.target as HTMLElement | null;
  // Esc in the search clears the search
  if (target?.closest(".yaml-editor, .tree-search")) return;
  if (target?.matches("input, textarea, select")) target.blur();
  // A dictionary object goes back to its dictionary
  void goUp(path.value.slice(0, kind.value === "object" ? -1 : -2), e, true);
}
onMounted(() => window.addEventListener("keydown", onEscape));
onBeforeUnmount(() => window.removeEventListener("keydown", onEscape));

// ------------------------------------------------------------------ signal

const rsignal = computed(() => {
  if (kind.value !== "signal" && kind.value !== "flag") return null;
  const sp = kind.value === "flag" ? path.value.slice(0, -2) : path.value;
  return rframe.value?.signals.find((s) => samePath(s.path, sp)) ?? null;
});

const signalPath = computed(() => (kind.value === "flag" ? path.value.slice(0, -2) : path.value));

function setLayout(field: "start_bit" | "bit_length", e: Event) {
  const s = rsignal.value;
  if (!s) return;
  const n = field === "start_bit"
    ? readInt(e, field, 0, MAX_FRAME_BITS - 1, s.start_bit)
    : readInt(e, field, 1, 64, s.bit_length);
  if (n === null) return;
  const start = field === "start_bit" ? n : s.start_bit;
  const length = field === "bit_length" ? n : s.bit_length;
  void actions.apply([{ op: "set_layout", path: s.path, start_bit: start, bit_length: length }]);
}

// Messages about the signal's position: overlaps and exceeding the DLC (on the whole signal) and messages of the start/length fields
const LAYOUT_CODES = ["bit-overlap", "signal-out-of-frame"];
const layoutDiags = computed(() => {
  if (kind.value !== "signal") return [];
  const sp = signalPath.value;
  return diags.value.filter((d) => (samePath(d.node, sp) && LAYOUT_CODES.includes(d.code))
    || ["start_bit", "bit_length", "byte", "byte_length", "bit"].some((k) => startsWith(d.node, [...sp, k])));
});
const wholeDiags = computed(() => layoutDiags.value.filter((d) => samePath(d.node, signalPath.value)));
const lengthDiags = computed(() => layoutDiags.value.filter((d) =>
  ["bit_length", "byte_length"].includes(String(d.node[signalPath.value.length]))));
const startDiags = computed(() => layoutDiags.value.filter((d) => !wholeDiags.value.includes(d) && !lengthDiags.value.includes(d)));

function worstLevel(ds: Diagnostic[]): string {
  return ds.some((d) => d.level === "error") ? "error" : ds.some((d) => d.level === "warning") ? "warning" : "";
}

const showValues = computed(() => {
  const n = node.value;
  if (!n) return false;
  if (kind.value === "flag") return true;
  if (kind.value !== "signal") return false;
  return n.values != null || (rsignal.value?.encoding ?? n.encoding) === "enum";
});
// Values from a named table of value_tables (#143): shown read-only, the table is edited in the YAML tab. A table
// of an included file is not in the map's data: its values come from the resolved signal then (without descriptions).
const namedValues = computed(() => (typeof node.value?.values === "string" && !boundStructure.value && store.state
  ? namedTable(store.state, data.value, node.value.values) : null));
const namedRows = computed(() => namedValues.value?.values
  ?? (kind.value === "signal" && rsignal.value
    ? Object.fromEntries(rsignal.value.values.map((v) => [String(v.value), v.name])) : undefined));

function openNamedTable() {
  const r = namedValues.value;
  if (r) void actions.openYaml(r.file, r.line);
}

// The encoding as written counts too: a bit field without flags may not parse yet
const showFlags = computed(() => kind.value === "signal"
  && (node.value?.flags != null || (rsignal.value?.encoding ?? node.value?.encoding) === "bitfield"));

// ------------------------------------------------------------------ lists of child nodes

const childFrames = computed(() => {
  if (kind.value !== "device" && kind.value !== "bus") return [];
  const own = (node.value?.frames ?? []).map((f: any, i: number) => {
    const p = [...path.value, "frames", i];
    return { f, p, rf: resolvedFrames.value.get(pathKey(p)), foreign: false };
  });
  const sent = kind.value === "device" ? [...resolvedFrames.value.values()]
    .filter((f) => f.path[1] === path.value[1] && f.sender === node.value?.name && f.device !== node.value?.name)
    .map((rf) => ({ f: getAt(data.value, rf.path), p: rf.path, rf, foreign: true })) : [];
  return [...own, ...sent]
    .filter(({ rf }) => kind.value !== "device" || rf?.direction !== "rx" || rf?.sender === node.value?.name)
    .sort((a, b) => (a.rf?.can_id ?? Infinity) - (b.rf?.can_id ?? Infinity))
    .map(({ f, p, rf, foreign }) => ({ path: p, foreign, name: f?.name ?? "—", label: displayName(f, lang.value),
      id: rf ? hex(rf.can_id) : "—", type: f?.canopen ?? "raw", desc: txt(f?.description, lang.value), n: rf?.signals.length ?? 0 }));
});

// SDO frames of a device are added and removed with the objects of its dictionary; the device can turn SDO off
const sdoOn = computed(() => kind.value === "device" && sdoEnabled(node.value));
const isSdo = (type: unknown) => kind.value === "device" && SDO_FUNCTIONS.includes(type as string);
function toggleSdo() {
  const ops: Op[] = [{ op: "set", path: [...path.value, "sdo_enabled"], value: sdoOn.value ? false : null }];
  const busPath = path.value.slice(0, 2);
  void actions.apply((d) => withSdo(d, busPath, ops));
}

/** Dictionary object of a signal as "0x2100:01" (index and subindex); "—" without an index. */
function odLabel(s: any): string {
  if (typeof s?.index !== "number") return "—";
  return `${hex(s.index, 4)}:${(s.subindex ?? 0).toString(16).toUpperCase().padStart(2, "0")}`;
}

const frameSignals = computed(() => {
  if (kind.value !== "frame" || !rframe.value) return [];
  return rframe.value.signals.map((s) => ({
    s, label: s.synthetic ? s.name : displayName(getAt(data.value, s.path), lang.value),
    desc: txt(getAt(data.value, s.path)?.description, lang.value),
    bits: rangeLabel(Math.min(...s.occupied), Math.max(...s.occupied)),
    od: odLabel(s.synthetic ? null : getAt(data.value, s.path)),
  }));
});

// An empty item "- " in the YAML draft is null: show a row without fields
const devices = computed(() => (kind.value === "bus" && Array.isArray(node.value?.devices)
  ? node.value.devices.map((d: any) => (d && typeof d === "object" ? d : {})) : []));

/** Who sends the frame and who receives it, as links to the devices (also when it is described at its receiver). */
const route = computed(() => {
  const f = rframe.value;
  if (!["frame", "signal", "flag"].includes(kind.value) || !f) return null;
  const devs: any[] = getAt(data.value, path.value.slice(0, 2))?.devices ?? [];
  const peer = (name: string) => {
    const i = devs.findIndex((d) => d?.name === name);
    return { name, label: i >= 0 ? deviceLabel(devs[i], lang.value) : name, path: i >= 0 ? [...path.value.slice(0, 2), "devices", i] : null };
  };
  return { sender: f.sender ? peer(f.sender) : null, receivers: f.receivers.map(peer) };
});

// ------------------------------------------------------------------ the frame workspace

// A frame, a signal or a flag: the bit map is on the left and the form of the selected node is an inspector on the
// right. A signal or a flag has a page of its own (#165): what belongs to the frame (the bus, the sender and the
// receivers, the list of signals) stays on the frame's page. The bit map keeps its place between the two, so that a
// signal selected with a click is dragged by the next one. An SDO frame has no form and keeps its own layout.
const workspace = computed(() => ["frame", "signal", "flag"].includes(kind.value) && !!rframe.value && rframe.value.length > 0
  && !!framePath.value && !isSdoFrame.value);
/** A signal or a flag, shown on a page of its own: what it is called and the way back (a flag goes back to its signal). */
const objectPage = computed(() => {
  if (kind.value !== "signal" && kind.value !== "flag") return null;
  const flag = kind.value === "flag";
  const i = rsignal.value ? rframe.value!.signals.indexOf(rsignal.value) : -1;
  const palette = store.state?.palette ?? [];
  return {
    label: flag ? t("Flag") : canopen.value ? t("Object") : t("Signal"),
    color: i >= 0 && palette.length ? palette[i % palette.length] : null,
    back: !flag ? t("Back to frame") : canopen.value ? t("Back to object") : t("Back to signal"),
    parent: path.value.slice(0, -2),
  };
});
const scroller = () => root.value?.closest<HTMLElement>(".content") ?? null;
// A node selected in the bit map leaves it where it is on the screen: the next press drags what this click has selected.
// The header and the page of a signal may be shorter than those of the frame; the difference is held as empty space.
const held = ref({ top: 0, height: 0 });
const release = () => { held.value = { top: 0, height: 0 }; };
const gridTop = () => root.value?.querySelector(".bitgrid-wrap")?.getBoundingClientRect().top ?? 0;
async function keepLayout(change: () => unknown) {
  const y = gridTop();
  await change();
  await nextTick();
  const el = scroller();
  if (!el || !objectPage.value) return;
  const down = gridTop() - y;
  if (down > 0) {
    held.value = { ...held.value, height: el.scrollTop + down + el.clientHeight };
    await nextTick();
  }
  el.scrollTop += down;
  const up = y - gridTop();
  if (up > 0) held.value = { ...held.value, top: held.value.top + up };
}
watch(() => !!objectPage.value, (on) => { if (!on) release(); });
onMounted(() => window.addEventListener("resize", release));
onBeforeUnmount(() => window.removeEventListener("resize", release));
// The bit map of a long frame takes several screens: links lead from it to what is below it (the form in a narrow window,
// the list of signals) and back. A link shows only while its target is out of view; it keeps its place meanwhile, so
// the layout does not move under the pointer.
const layoutCard = ref<HTMLElement | null>(null);
const listCard = ref<HTMLElement | null>(null);
const propsCard = ref<HTMLElement | null>(null);
const away = ref({ propsBelow: false, props: false, list: false, layout: false, back: false, over: false });
function look() {
  const el = scroller();
  const card = layoutCard.value;
  if (!el || !card || !workspace.value) return;
  const view = el.getBoundingClientRect();
  const layout = card.getBoundingClientRect();
  const top = (x: Element | null | undefined) => x?.getBoundingClientRect().top ?? 0;
  // A heading with a line or two under it counts as in view
  const below = (x: HTMLElement | null) => !!x && top(x) > view.bottom - 80;
  const byte = card.querySelector(".bg-cell.selected, .rb-sig.sel") ?? card.querySelector(".bitgrid-wrap");
  const back = root.value?.querySelector(".ne-back");
  const next = { propsBelow: top(propsCard.value) >= layout.bottom, props: below(propsCard.value), list: below(listCard.value),
    layout: !!byte && byte.getBoundingClientRect().top < view.top, back: !!back && back.getBoundingClientRect().bottom < view.top,
    over: layout.top < view.top };
  if (JSON.stringify(next) !== JSON.stringify(away.value)) away.value = next;
}
let sizes: ResizeObserver | null = null;
onMounted(() => {
  scroller()?.addEventListener("scroll", look, { passive: true });
  sizes = new ResizeObserver(look);
  sizes.observe(scroller()!);
  sizes.observe(root.value!);
});
onBeforeUnmount(() => { scroller()?.removeEventListener("scroll", look); sizes?.disconnect(); });
watch([() => pathKey(path.value), layoutView, propsCard, listCard], () => nextTick(look));

/** Go to a section of the page: to its start, with the focus on its title. */
function jump(card: HTMLElement | null) {
  const el = scroller();
  if (!card || !el) return;
  el.scrollTop += card.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
  card.querySelector<HTMLElement>("[tabindex='-1']")?.focus({ preventScroll: true });
}
/** Back to the bit map: to the first byte of the selected signal, under the heading of the layout. */
function jumpToLayout() {
  const card = layoutCard.value;
  jump(card);
  const byte = card?.querySelector(".bg-cell.selected, .rb-sig.sel");
  const el = scroller();
  if (byte && el) el.scrollTop += Math.max(0, byte.getBoundingClientRect().top - el.getBoundingClientRect().top - 120);
}

// A signal picked in the list below the bit map opens at the top of its page; back in the frame, the list is where it was
const listScroll = { frame: "", top: 0 };
async function openFromList(p: Path, e: Event) {
  listScroll.frame = pathKey(path.value);
  listScroll.top = scroller()?.scrollTop ?? 0;
  await openNode(p, e);
  await nextTick();
  scroller()?.scrollTo({ top: 0 });
}
watch(() => pathKey(path.value), async (key) => {
  if (!listScroll.frame || key.startsWith(listScroll.frame + "/")) return;
  const { frame, top } = listScroll;
  listScroll.frame = "";
  if (key !== frame) return;
  await nextTick();
  scroller()?.scrollTo({ top });
});
// A device or a bus has the same layout: the exchange or the devices on the left, the form as an inspector on the right
const hub = computed(() => kind.value === "device" || kind.value === "bus");
// The document: its overview (the buses, the history, the form as an inspector) and the PDF template on a tab of its own
const docTab = ref<"overview" | "pdf">("overview");
const docOverview = computed(() => kind.value === "document" && docTab.value === "overview");
const docPdf = computed(() => kind.value === "document" && docTab.value === "pdf");
const wide = computed(() => workspace.value || hub.value || docOverview.value);
// The sections of the inspector fold only when there are several; a lone section is just the form
const accordion = computed(() => wide.value && sections.value.length + (muxControl.value ? 1 : 0) > 1);
const history = computed<any[]>(() => data.value?.document?.history ?? []);
/** The capsule of the document and of its history: a few facts in one line. */
const infoCapsule = computed<Array<{ text: string; tone?: string }> | null>(() => {
  if (kind.value === "document") {
    const langDef = (FORMS.document ?? []).flatMap((sec) => sec.fields).find((f) => f.key === "language");
    const language = langDef ? optionsOf(langDef, formCtx.value).find(([v]) => v === node.value?.language)?.[1] : "";
    return [
      ...(node.value?.version ? [{ text: `${t("Version")} ${node.value.version}` }] : []),
      ...(language ? [{ text: String(language) }] : []),
      { text: `${t("Buses")} ${buses.value.length}` },
      { text: `${t("Frames")} ${buses.value.reduce((n: number, b: any) => n + b.frames, 0)}` },
      { text: `${t("Entries")} ${history.value.length}`, tone: history.value.length ? "ok" : undefined },
    ];
  }
  if (kind.value === "history") {
    return [
      { text: txt(data.value?.document?.title, lang.value) || t("Document") },
      ...(history.value.length ? [{ text: t("Latest {version}", { version: history.value[0]?.version }), tone: "ok" }] : []),
      { text: `${t("Entries")} ${history.value.length}` },
    ];
  }
  return null;
});

/** The capsule over the heading: the bus, the sender and the receivers of the frame. */
const capsule = computed(() => {
  if (!workspace.value || kind.value !== "frame") return null;
  const bp = path.value.slice(0, 2);
  const bus = getAt(data.value, bp);
  return { busPath: bp, bus: displayName(bus, lang.value),
    speed: typeof bus?.bitrate === "number" && bus.bitrate > 0 ? `${bus.bitrate / 1000} kbit/s` : "" };
});
const receiversMenu = ref(false);
watch(() => pathKey(path.value), () => { receiversMenu.value = false; });
function closeReceivers(e: Event) {
  if (!(e.target as HTMLElement | null)?.closest(".cap-wrap")) receiversMenu.value = false;
}
function onReceiversKey(e: KeyboardEvent) {
  if (e.key === "Escape" && receiversMenu.value) { receiversMenu.value = false; e.preventDefault(); }
}
onMounted(() => { document.addEventListener("click", closeReceivers); window.addEventListener("keydown", onReceiversKey, true); });
onBeforeUnmount(() => { document.removeEventListener("click", closeReceivers); window.removeEventListener("keydown", onReceiversKey, true); });
const receiversLabel = computed(() => {
  const r = route.value?.receivers ?? [];
  return !r.length ? t("no receivers") : r.length <= 3 ? r.map((x) => x.label).join(", ") : t("{n} receivers", { n: r.length });
});
/** Receivers written in the frame itself (the only ones that can be removed from here). */
const writtenReceivers = computed<string[]>(() => (framePath.value && getAt(data.value, [...framePath.value, "receivers"])) || []);
/** Devices of the bus that could receive the frame: not its sender, not yet receivers. */
const receiverCandidates = computed(() => {
  const taken = new Set([route.value?.sender?.name, ...(route.value?.receivers ?? []).map((r) => r.name)]);
  return formCtx.value.devices.filter((d) => !taken.has(d.name));
});
function addReceiver(name: string) {
  if (!framePath.value) return;
  void actions.apply([{ op: "set", path: [...framePath.value, "receivers"], value: [...writtenReceivers.value, name] }]);
}

// The inspector's sections fold like an accordion: one is open, the first by default; each kind remembers its own
const openSections = ref<Record<string, string>>({});
const sectionName = (title: string | undefined) => title ?? "General";
const isOpen = (title: string | undefined) =>
  (openSections.value[kind.value] ?? sectionName(sections.value[0]?.title)) === sectionName(title);
function toggleSection(title: string | undefined) {
  openSections.value = { ...openSections.value, [kind.value]: isOpen(title) ? "-" : sectionName(title) };
}
/** The section with the field at this path of the node; null if no field of the form is there. */
function sectionOf(p: Path) {
  if (!startsWith(p, path.value)) return null;
  const key = String(p[path.value.length]);
  const custom = ["start_bit", "bit_length", "byte", "bit", "byte_length"].includes(key) ? "position"
    : ["trigger", "cycle_ms"].includes(key) ? "transmission" : null;
  return sections.value.find((sec) => (custom && sec.custom === custom) || sec.fields.some((f) => startsWith(p, fieldPath(f)))) ?? null;
}
// Going to a message of the Validation panel opens the section of its field
watch(() => store.focusPath, (p) => {
  const sec = p ? sectionOf(p) : null;
  if (sec && !isOpen(sec.title)) toggleSection(sec.title);
});
/** One line for a folded section: the values it holds. */
function sectionSummary(sec: { custom: string | null; fields: FieldDef[] }): string {
  if (sec.custom === "position" && rsignal.value) {
    return t("bits {range}", { range: rangeLabel(Math.min(...rsignal.value.occupied), Math.max(...rsignal.value.occupied)) });
  }
  const parts: string[] = [];
  if (sec.custom === "transmission" && txMode.value) {
    parts.push(txMode.value === "cyclic_event" ? t("cyclic and on event") : txMode.value === "cyclic" ? t("cyclic")
      : txMode.value === "event" ? t("on event") : t("on request"));
    if (txCyclic.value && txCycle.value != null) parts.push(`${txCycle.value} ms`);
    return parts.join(", ");
  }
  for (const f of sec.fields) {
    const v = shownValue(f);
    if (typeof v === "number" && f.type === "hex") parts.push(hex(v, ({ id: 3, pgn: 4, index: 4 } as Record<string, number>)[f.key] ?? 2));
    else if (Array.isArray(v)) { if (v.length) parts.push(v.join(", ")); }
    else if (v != null && v !== "" && v !== false && typeof v !== "object") parts.push(String(v));
  }
  return parts.slice(0, 4).join(", ");
}
const muxSummary = computed(() => (muxControl.value?.selector
  ? t("sent at certain selector values: {n}", { n: muxControl.value.switched }) : t("off")));

/** Exchange of the device, computed from the senders and receivers of all frames of the bus. */
const exchange = computed(() => {
  if (kind.value !== "device") return null;
  const name = node.value?.name;
  const bus = getAt(data.value, path.value.slice(0, 2));
  const label = (n: string | null) => {
    const d = n ? (bus?.devices ?? []).find((x: any) => x?.name === n) : null;
    return !n ? "—" : d ? deviceLabel(d, lang.value) : n;
  };
  const onBus = (store.state?.resolved?.frames ?? []).filter((f) => f.path[1] === path.value[1])
    .sort((a, b) => (a.can_id ?? Infinity) - (b.can_id ?? Infinity));
  const row = (f: (typeof onBus)[number], peer: string) => ({
    path: f.path, name: f.name, label: displayName(getAt(data.value, f.path), lang.value), peer,
    id: hex(f.can_id, f.extended ? 8 : 3),
    desc: txt(getAt(data.value, f.path)?.description, lang.value), type: getAt(data.value, f.path)?.canopen,
  });
  return {
    // The own device can be removed from the receivers of another's frame; an own RX frame can only be deleted
    receives: onBus.filter((f) => f.receivers.includes(name))
      .map((f) => ({ ...row(f, label(f.sender)), foreign: f.device !== name })),
  };
});

/** Name of a device of the bus as it is written everywhere else (the abbreviation, else the title, else the name). */
function peerLabel(name: string): string {
  const d = (getAt(data.value, path.value.slice(0, 2))?.devices ?? []).find((x: any) => x?.name === name);
  return d ? deviceLabel(d, lang.value) : name;
}
/** Every message of the bus once, those of its devices too: by CAN ID, a frame described at its sender wins over a copy at a receiver. */
const busFrames = computed(() => {
  if (kind.value !== "bus") return [];
  const seen = new Map<string, ResolvedFrame>();
  for (const f of (store.state?.resolved?.frames ?? []).filter((x) => x.path[1] === path.value[1])) {
    const key = f.can_id != null ? `${f.can_id}:${f.extended}` : pathKey(f.path);
    const old = seen.get(key);
    if (!old || (old.direction === "rx" && f.direction !== "rx")) seen.set(key, f);
  }
  return [...seen.values()].sort((a, b) => (a.can_id ?? Infinity) - (b.can_id ?? Infinity)).map((f) => {
    const nd = getAt(data.value, f.path);
    return { path: f.path, name: f.name, label: displayName(nd, lang.value), id: hex(f.can_id, f.extended ? 8 : 3),
      type: nd?.canopen ?? "raw", desc: txt(nd?.description, lang.value), n: f.signals.length,
      sender: f.sender ? peerLabel(f.sender) : "—", own: f.path[2] === "frames" };
  });
});
/** The device page: what it transmits (with the receivers) and what it receives (with the senders), one list. */
const exchangeTx = computed(() => childFrames.value.map((f) => ({ ...f, peers: (resolvedFrames.value.get(pathKey(f.path))?.receivers ?? []).map(peerLabel) })));
const exchangeRx = computed(() => exchange.value?.receives ?? []);
/** Frames a device of the bus sends and receives, for the bus page. */
const deviceStats = computed(() => {
  const frames = kind.value === "bus" ? [...(store.state?.resolved?.frames ?? [])].filter((f) => f.path[1] === path.value[1]) : [];
  return devices.value.map((d: any) => ({
    sends: frames.filter((f) => f.sender === d.name).length,
    receives: frames.filter((f) => f.receivers.includes(d.name)).length,
  }));
});
/** The capsule of a device or a bus: the bus, how many frames the device sends and receives; or the bus's own facts. */
const hubCapsule = computed(() => {
  if (!hub.value) return null;
  const bp = path.value.slice(0, 2);
  const bus = getAt(data.value, bp);
  const speed = typeof bus?.bitrate === "number" && bus.bitrate > 0 ? `${bus.bitrate / 1000} kbit/s` : "";
  if (kind.value === "device") {
    return { busPath: bp, bus: displayName(bus, lang.value), speed, tx: exchangeTx.value.length, rx: exchangeRx.value.length };
  }
  const protocolDef = (FORMS.bus ?? []).flatMap((sec) => sec.fields).find((f) => f.key === "protocol");
  const protocol = protocolDef ? optionsOf(protocolDef, formCtx.value).find(([v]) => v === (node.value?.protocol ?? "canopen"))?.[1] : "";
  return { busPath: bp, protocol: protocol ? String(protocol) : "", speed, devices: devices.value.length, frames: busFrames.value.length };
});

const buses = computed(() => {
  if (kind.value !== "document") return [];
  return (data.value?.buses ?? []).map((b: any, i: number) => ({
    path: ["buses", i], name: b?.name ?? "—", label: displayName(b, lang.value), protocol: b?.protocol ?? "can",
    devices: b?.devices?.length ?? 0,
    frames: (b?.frames?.length ?? 0) + (b?.devices ?? []).reduce((n: number, d: any) => n + (d?.frames?.length ?? 0), 0),
  }));
});
// SDO exchanges only for CANopen frames
const canAddSdo = computed(() => kind.value === "frame" && (data.value?.buses?.[Number(path.value[1])]?.protocol ?? "canopen") === "canopen"
  && (node.value?.sdo != null || ["sdo_tx", "sdo_rx"].includes(node.value?.canopen)));
const isListItem = computed(() => typeof path.value[path.value.length - 1] === "number" && path.value.length > 1);

function onCreate(start: number, length: number) {
  const frame = framePath.value;
  if (frame) void keepLayout(() => addSignal(frame, { start_bit: start, bit_length: length }));
}
function onLayout(p: Path, start: number, length: number) {
  void actions.apply([{ op: "set_layout", path: p, start_bit: start, bit_length: length }]);
}
/** A flag moved or resized in the bit layout; a length of 1 is not written (#150). */
function onFlag(p: Path, bit: number, length: number) {
  if (String(getAt(data.value, [...p.slice(0, -2), "values"]) ?? "").startsWith("structure:")) return;
  const written = getAt(data.value, [...p, "bit_length"]) != null;
  void actions.apply([{ op: "set", path: [...p, "bit"], value: bit },
    ...(length > 1 ? [{ op: "set" as const, path: [...p, "bit_length"], value: length }]
      : written ? [{ op: "remove" as const, path: [...p, "bit_length"] }] : [])]);
}
function selectLayoutNode(p: Path) {
  const parent = p.slice(0, -2);
  const bound = p[p.length - 2] === "flags" && String(getAt(data.value, [...parent, "values"]) ?? "").startsWith("structure:");
  void keepLayout(() => actions.select(bound ? parent : p));
}

// ------------------------------------------------------------------ multiplexing of the frame (#149)

// The selector is a signal or a field of a bit field that has a value table, and is not switched by a selector
// itself; the selector written in the map is offered even if it is neither
const muxControl = computed(() => {
  if (kind.value !== "frame" || !rframe.value) return null;
  const signals: any[] = Array.isArray(node.value?.signals) ? node.value.signals : [];
  const options: { key: string; label: string; path: Path }[] = [];
  let selector = "";
  for (const s of rframe.value.signals) {
    if (s.synthetic) continue;
    const label = displayName(getAt(data.value, s.path), lang.value);
    if (s.multiplexer) selector = pathKey(s.path);
    if (s.multiplexer || (s.mux === null && s.values.length)) options.push({ key: pathKey(s.path), label, path: s.path });
    s.flags.forEach((f, i) => {
      const fp = [...s.path, "flags", i];
      if (f.multiplexer) selector = pathKey(fp);
      if (f.multiplexer || (s.mux === null && f.values.length)) options.push({ key: pathKey(fp), label: `${label} · ${f.name}`, path: fp });
    });
  }
  return { selector, options, switched: signals.filter((x) => x?.mux != null).length };
});

async function setSelector(e: Event) {
  const el = e.target as HTMLSelectElement;
  const key = el.value;
  const signals: any[] = Array.isArray(node.value?.signals) ? node.value.signals : [];
  const at = (i: number) => [...path.value, "signals", i];
  const ops: Op[] = [];
  // The former selector, a signal or a field, stops being one
  signals.forEach((x, i) => {
    if (x?.multiplexer && pathKey(at(i)) !== key) ops.push({ op: "remove", path: [...at(i), "multiplexer"] });
    (Array.isArray(x?.flags) ? x.flags : []).forEach((f: any, j: number) => {
      const fp = [...at(i), "flags", j];
      if (f?.multiplexer && pathKey(fp) !== key) ops.push({ op: "remove", path: [...fp, "multiplexer"] });
    });
  });
  if (key) {
    const chosen = muxControl.value?.options.find((o) => o.key === key);
    if (chosen) ops.push({ op: "set", path: [...chosen.path, "multiplexer"], value: true });
  } else {
    // Without a selector the selector values of the signals mean nothing: they go too, after a question
    const switched = signals.map((x, i) => (x?.mux != null ? i : -1)).filter((i) => i >= 0);
    if (switched.length) {
      const names = switched.map((i) => signals[i].name).join(", ");
      const answer = await askUser(t("Turn multiplexing off"),
        t("{names}: sent at certain selector values (mux). Turning multiplexing off removes these selector values.", { names }),
        [{ label: t("Cancel"), value: "cancel" }, { label: t("Turn off"), value: "off", kind: "danger" }]);
      if (answer !== "off") {
        el.value = muxControl.value?.selector ?? "";
        return;
      }
      for (const i of switched) ops.push({ op: "remove", path: [...at(i), "mux"] });
    }
  }
  if (framePath.value) store.muxView[pathKey(framePath.value)] = null;
  if (ops.length) void actions.apply(ops);
}
</script>

<template>
  <div v-if="store.state?.data" ref="root" class="node-editor" :class="{ workspace: workspace, stack: hub || docOverview }"
       :style="{ minHeight: held.height ? held.height + 'px' : undefined }">
    <div class="ne-top" :class="{ tabbed: !!structureOwner || kind === 'document' }"
         :style="{ paddingBottom: held.top ? held.top + 'px' : undefined }">
    <header class="ne-head">
      <div class="ne-id">
        <div v-if="kind !== 'document'" class="crumbs">
          <button type="button" @click="goUp(['document'], $event)">{{ txt(data?.document?.title, lang) || t("Document") }}</button>
          <template v-for="c in crumbs" :key="c.path.join('/')">
            <Icon name="chevr" class="sep" /><button type="button" @click="goUp(c.path, $event)"><SepText :text="c.label" /></button>
          </template>
        </div>
        <div class="ne-titlerow">
        <button v-if="objectPage" type="button" class="small ne-back" :title="objectPage.back + ' (Esc)'" @click="goUp(objectPage.parent, $event, true)">
          <Icon name="back" />{{ objectPage.back }}</button>
        <h2 tabindex="-1">
          <span v-if="objectPage?.color" class="swatch" :style="{ background: objectPage.color }" />
          <InlineRename v-if="renaming" :path="path" :field="renaming"
                        :value="renaming === 'title' ? nodeTitle : node?.[renaming] ?? ''" @done="renaming = null" />
          <template v-else-if="canRename(path)">
            <template v-if="kind === 'device' && node?.short">
              <span class="renamable" :title="t('Double-click to edit the abbreviation')"
                    @dblclick="renaming = 'short'">{{ node.short }}</span><span class="vsep" aria-hidden="true" />
            </template>
            <span v-if="nodeTitle" class="renamable" :title="t('Double-click to edit the title')"
                  @dblclick="renaming = 'title'">{{ nodeTitle }}</span>
            <span class="renamable mono" :class="{ secondary: !!nodeTitle }" :title="t('Double-click to edit the identifier')"
                  @dblclick="renaming = 'name'">{{ node?.name }}</span>
          </template>
          <template v-else>
            <SepText :text="kind === 'document' ? txt(node?.title, lang) : kind === 'history' ? t('Revision history')
              : kind === 'revision' ? node?.version : kind === 'objects' ? displayName(getAt(data, path.slice(0, -1)), lang)
                : node?.name" />
          </template>
          <span v-if="kind === 'frame' && rframe" class="mono id-badge">{{ hex(rframe.can_id, rframe.extended ? 8 : 3) }}</span>
          <span v-if="objectPage" class="tag">{{ objectPage.label }}</span>
        </h2>
        <!-- A frame: the bus, the sender and the receivers in one capsule -->
        <div v-if="capsule" class="cap-wrap">
          <div class="cap">
            <button type="button" class="cap-seg" :title="t('Bus')" :data-open="pathKey(capsule.busPath)" @click="openNode(capsule.busPath, $event)">
              <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8h13M4 8V5.5M8 8V5.5M12 8V5.5M4 8v2.5M8 8v2.5M12 8v2.5" /></svg>
              <SepText :text="capsule.bus" /><span v-if="capsule.speed" class="u">{{ capsule.speed }}</span>
            </button>
            <button v-if="route?.sender" type="button" class="cap-seg tx" :disabled="!route.sender.path" :title="t('Sender')"
                    :data-open="route.sender.path ? pathKey(route.sender.path) : undefined" @click="openNode(route.sender.path!, $event)">
              <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8h9M8 4.5 11.5 8 8 11.5M13.5 3v10" /></svg>
              <SepText :text="route.sender.label" />
            </button>
            <span v-else class="cap-seg plain muted">{{ t("Sender") }}: {{ t("outside the map") }}</span>
            <button type="button" class="cap-seg rx" :title="t('Receivers')" aria-haspopup="menu" :aria-expanded="receiversMenu"
                    @click.stop="receiversMenu = !receiversMenu">
              <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3v10M5 8h8.5M10 4.5 13.5 8 10 11.5" /></svg>
              {{ receiversLabel }}
              <svg class="i chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
            </button>
          </div>
          <div v-if="receiversMenu" class="cap-menu" role="menu">
            <h6>{{ t("Receives this frame") }}</h6>
            <div v-for="r in route?.receivers ?? []" :key="r.name" class="cap-item">
              <button type="button" class="cap-open" role="menuitem" :disabled="!r.path" @click="openNode(r.path!, $event); receiversMenu = false">{{ r.label }}</button>
              <button v-if="!readonly && writtenReceivers.includes(r.name)" type="button" class="icon danger"
                      :title="t('Stop receiving (remove from receivers)')" :aria-label="t('Stop receiving (remove from receivers)')"
                      @click.stop="stopReceiving(framePath!, r.name)">
                <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
              </button>
            </div>
            <p v-if="!route?.receivers.length" class="muted cap-empty">{{ t("no receivers") }}</p>
            <template v-if="!readonly && receiverCandidates.length">
              <h6 class="cap-add">{{ t("Add receiver") }}</h6>
              <button v-for="d in receiverCandidates" :key="d.name" type="button" role="menuitem" class="cap-item add"
                      @click="addReceiver(d.name)">
                <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>{{ d.label }}
              </button>
            </template>
          </div>
        </div>
        <div v-else-if="hubCapsule" class="cap-wrap">
          <div class="cap">
            <button v-if="kind === 'device'" type="button" class="cap-seg" :title="t('Bus')" @click="goUp(hubCapsule.busPath, $event)">
              <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8h13M4 8V5.5M8 8V5.5M12 8V5.5M4 8v2.5M8 8v2.5M12 8v2.5" /></svg>
              <SepText :text="hubCapsule.bus" /><span v-if="hubCapsule.speed" class="u">{{ hubCapsule.speed }}</span>
            </button>
            <template v-if="kind === 'device'">
              <span class="cap-seg tx plain">
                <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8h9M8 4.5 11.5 8 8 11.5M13.5 3v10" /></svg>{{ t("Transmits") }} {{ hubCapsule.tx }}</span>
              <span class="cap-seg rx plain">
                <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3v10M5 8h8.5M10 4.5 13.5 8 10 11.5" /></svg>{{ t("Receives") }} {{ hubCapsule.rx }}</span>
            </template>
            <template v-else>
              <span v-if="hubCapsule.protocol" class="cap-seg plain">{{ hubCapsule.protocol }}</span>
              <span v-if="hubCapsule.speed" class="cap-seg plain">{{ hubCapsule.speed }}</span>
              <span class="cap-seg plain">{{ t("Devices") }} {{ hubCapsule.devices }}</span>
              <span class="cap-seg plain">{{ t("Frames") }} {{ hubCapsule.frames }}</span>
            </template>
          </div>
        </div>
        <div v-else-if="infoCapsule" class="cap-wrap">
          <div class="cap">
            <span v-for="(seg, i) in infoCapsule" :key="i" class="cap-seg plain" :class="seg.tone">{{ seg.text }}</span>
          </div>
        </div>
        </div>
      </div>
      <div class="ne-actions">
        <button v-if="refPath" class="icon" :title="t('Copy path {path}', { path: refPath })"
                :aria-label="t('Copy path {path}', { path: refPath })" @click="copyRefPath()">
          <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1" /></svg>
        </button>
        <!-- The node comes from an included file: the file and "Open the YAML" live here, not in a banner -->
        <div v-if="includedFile" class="menu">
          <button class="icon" :title="t('From the included file {file}', { file: includedFile })" :aria-label="t('More')"
                  aria-haspopup="menu" :aria-expanded="fileMenu" @click.stop="fileMenu = !fileMenu">
            <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h.01M8 8h.01M12.5 8h.01" /></svg>
          </button>
          <div v-if="fileMenu" class="dropdown" role="menu" @click="fileMenu = false">
            <div class="dd-title">{{ t("From the included file {file}", { file: includedFile }) }}</div>
            <button role="menuitem" class="dd-icon" @click="actions.openYaml(includedFile)"><Icon name="file" />{{ t("Open the YAML of {file}", { file: includedFile }) }}</button>
          </div>
        </div>
        <button v-if="kind === 'history' && !readonly && history.length" class="primary" @click="addRevision">+ {{ t("Entry") }}</button>
        <template v-if="isListItem && !readonly && !store.selectedSender">
          <button class="icon" :title="t('Duplicate')" :aria-label="t('Duplicate')" @click="duplicateNode(path)">
            <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" /></svg>
          </button>
          <button class="icon danger" :title="store.selectedVia ? t('Stop receiving (remove from receivers)') : t('Delete (Del)')"
                  :aria-label="t('Delete')" @click="removeSelected()">
            <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8" /></svg>
          </button>
        </template>
      </div>
    </header>

    <nav v-if="kind === 'document'" class="structure-tabs doc-tabs" role="tablist">
      <button class="tab" :data-l="t('Overview')" :class="{ active: docTab === 'overview' }" role="tab" :aria-selected="docTab === 'overview'" @click="docTab = 'overview'">{{ t("Overview") }}</button>
      <button class="tab" :data-l="t('PDF template')" :class="{ active: docTab === 'pdf' }" role="tab" :aria-selected="docTab === 'pdf'" @click="docTab = 'pdf'">{{ t("PDF template") }}</button>
    </nav>
    <StructureNavigation v-if="structureOwner" :owner="structureOwner"
                         :active="activeStructure || (['objects', 'object', 'od_entry'].includes(kind) ? 'objects' : '')"
                         @select="selectStructure" />
    </div>
    <StructuresPanel v-if="activeStructure && structureOwner" :key="pathKey(structureOwner) + activeStructure"
                     :owner="structureOwner" :name="activeStructure" />
    <template v-if="!activeStructure">

    <div v-for="d in ownDiags" :key="d.code + d.message" class="banner" :class="d.level">
      <b>{{ d.code }}</b>: {{ d.message }}
      <button v-if="d.code === 'rx-duplicate' && rxTwin && !readonly" class="small fix"
              @click="receiveFrame(path, rxTwin.path)">{{ t("Receive frame {frame}", { frame: rxTwin.label }) }}</button>
    </div>
    <p v-if="route && !workspace && kind === 'frame'" class="frame-route">
      <span class="muted">{{ t("Sender") }}:</span>
      <button v-if="route.sender?.path" type="button" class="node-link" :data-open="pathKey(route.sender.path)" @click="openNode(route.sender.path, $event)"><SepText :text="route.sender.label" /></button>
      <span v-else-if="route.sender"><SepText :text="route.sender.label" /></span>
      <span v-else class="muted">{{ t("outside the map") }}</span>
      <span class="muted"><Icon name="arrow" class="inl" /> {{ t("Receivers") }}:</span>
      <template v-for="(r, i) in route.receivers" :key="r.name">
        <span v-if="i" class="muted">, </span>
        <button v-if="r.path" type="button" class="node-link" :data-open="pathKey(r.path)" @click="openNode(r.path, $event)">{{ r.label }}</button><span v-else>{{ r.label }}</span>
      </template>
      <span v-if="!route.receivers.length" class="muted">—</span>
    </p>
    <div v-if="kind === 'frame' && store.selectedVia" class="banner info">
      {{ t("The frame is described at its sender; {device} receives it. Delete or ✕ stops receiving it and keeps the frame.",
           { device: viaLabel }) }}
    </div>

    <div :class="wide ? 'ne-split' : 'ne-plain'">
    <div :class="wide ? 'ne-main' : 'ne-plain'">
    <!-- Bit map for a frame, a signal, a flag -->
    <section v-if="rframe && rframe.length > 0 && ['frame', 'signal', 'flag', 'sdo'].includes(kind)" ref="layoutCard" class="card">
      <h3 class="layout-head" :class="{ stuck: workspace, over: away.over }" tabindex="-1">
        <template v-if="objectPage">{{ t("Position in the frame") }}</template>
        <template v-else>{{ t("Frame layout") }} <span class="chip">{{ frameData?.name }}</span>
          <span class="muted">{{ t("{n} bytes", { n: rframe.length }) }}</span></template>
        <span v-if="workspace" class="jumps">
          <button v-if="away.propsBelow" type="button" class="small" :class="{ away: away.props }" :title="t('Go to the properties, below the layout')"
                  @click="jump(propsCard)"><Icon name="down" />{{ t("Properties") }}</button>
          <!-- With the form in view, its own link is enough -->
          <button v-if="objectPage" type="button" class="small" :class="{ away: away.back && (away.props || !away.propsBelow) }" :title="objectPage.back + ' (Esc)'"
                  :aria-label="objectPage.back" @click="goUp(objectPage.parent, $event, true)">
            <Icon name="back" /><span class="lb">{{ objectPage.back }}</span></button>
          <button v-if="kind === 'frame'" type="button" class="small" :class="{ away: away.list }"
                  :title="canopen ? t('Go to the list of objects, below the layout') : t('Go to the list of signals, below the layout')"
                  @click="jump(listCard)"><Icon name="down" />{{ canopen ? t("Objects") : t("Signals") }}</button>
        </span>
        <span v-if="!isSdoFrame" class="layout-meta">
          <span v-if="!objectPage" class="free">
            <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="M8 7.2V11M8 5v.01" /></svg>
            {{ t("{n} bits free", { n: freeBits }) }}
          </span>
          <span class="view-switch" role="group" :aria-label="t('View')">
            <button type="button" :class="{ on: layoutView === 'grid' }" :aria-pressed="layoutView === 'grid'"
                    @click="setLayoutView('grid')">{{ t("Grid") }}</button>
            <button type="button" :class="{ on: layoutView === 'ribbon' }" :aria-pressed="layoutView === 'ribbon'"
                    @click="setLayoutView('ribbon')">{{ t("Ribbon") }}</button>
          </span>
        </span>
      </h3>
      <SdoFrame v-if="isSdoFrame" :direction="frameData.canopen" :frame="rframe" :palette="store.state.palette" />
      <BitGrid v-else :frame="rframe" :view="layoutView" :selected="path" :palette="store.state.palette" :readonly="readonly" :objects="canopen"
               v-model:mux-value="muxValue" :synthetic="synthName" @synthetic="synthName = $event"
               @select="selectLayoutNode" @create="onCreate" @layout="onLayout" @flag="onFlag" />
    </section>

    <!-- A signal of an SDO frame laid out by mapcan: its place and its values, which come from the dictionary -->
    <section v-if="synthSignal && !isSdoFrame" class="card">
      <h3>{{ synthSignal.name }} <span class="muted">{{ t("bits {range}", { range: rangeLabel(Math.min(...synthSignal.occupied), Math.max(...synthSignal.occupied)) }) }}
        · {{ synthSignal.encoding }}</span></h3>
      <p class="muted">
        {{ synthSignal.name === "sdo_object"
          ? t("The index (bytes 1–2) and the subindex (byte 3) of the object. Its values are the objects of the dictionary and those the SDO exchanges address: they are written in the map as the objects of the bus and of the device, not here.")
          : t("mapcan lays this out from the SDO exchanges of the frame.") }}
      </p>
      <table v-if="synthValues.length" class="list">
        <thead><tr><th>{{ t("Value") }}</th><th v-if="synthSignal.name === 'sdo_object'">{{ t("Object") }}</th><th>{{ t("Name") }}</th></tr></thead>
        <tbody>
          <tr v-for="v in synthValues" :key="v.value" :class="{ clickable: !!v.target }" @click="v.target && openNode(v.target, $event)">
            <td class="mono">{{ v.raw }}</td>
            <td v-if="synthSignal.name === 'sdo_object'" class="mono">{{ v.od }}</td>
            <td class="mono"><button v-if="v.target" type="button" class="node-link" :data-open="pathKey(v.target)">{{ v.name }}</button><template v-else>{{ v.name }}</template></td>
          </tr>
        </tbody>
      </table>
    </section>

    <ObjectsTable v-if="kind === 'objects'" :key="pathKey(path)" :owner="path.slice(0, -1)" />

    <!-- Signals of the frame -->
    <section v-if="kind === 'frame' && !isSdoFrame" ref="listCard" class="card">
      <h3 tabindex="-1">
        {{ canopen ? t("Objects") : t("Signals") }} <span class="muted">{{ frameSignals.length }}</span>
        <span v-if="workspace" class="jumps">
          <button type="button" class="small" :class="{ away: away.layout }" @click="jumpToLayout"><Icon name="up" />{{ t("Layout") }}</button>
        </span>
        <span v-if="!readonly" class="card-actions">
          <button v-if="canAddSdo" class="small" @click="addSdo(path)">+ {{ t("SDO exchange") }}</button>
          <button class="small" @click="addSignal(path)">+ {{ canopen ? t("Object") : t("Signal") }}</button>
        </span>
      </h3>
      <table v-if="frameSignals.length" class="list">
        <thead><tr><th><span class="sr-only">{{ t("Color") }}</span></th><th>{{ canopen ? t("Object") : t("Signal") }}</th><th v-if="canopen">{{ t("Index") }}</th>
          <th>{{ t("Bits") }}</th><th>{{ t("Type") }}</th><th>{{ t("Description") }}</th></tr></thead>
        <tbody>
          <tr v-for="(r, i) in frameSignals" :key="r.s.name" class="clickable"
              @click="r.s.synthetic ? (synthName = r.s.name) : openFromList(r.s.path, $event)">
            <td><span class="swatch" :style="{ background: store.state.palette[i % store.state.palette.length] }" /></td>
            <td><button type="button" class="node-link" :data-open="r.s.synthetic ? undefined : pathKey(r.s.path)"><SepText :text="r.label" /></button><span v-if="r.label !== r.s.name" class="ident">{{ r.s.name }}</span><span
              v-if="r.s.synthetic" class="muted"> (SDO)</span></td>
            <td v-if="canopen" class="mono">{{ r.od }}</td>
            <td class="mono">{{ r.bits }}</td>
            <td>{{ r.s.encoding }}<span v-if="r.s.mux" class="muted"> · mux {{ r.s.mux.join(", ") }}</span></td>
            <td>{{ r.desc }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">{{ canopen ? t("No objects yet. Drag across the bits in the layout above or click “+ Object”.")
        : t("No signals yet. Drag across the bits in the layout above or click “+ Signal”.") }}</p>
    </section>

    <!-- Values taken from a structure: shown, edited in the structure; "Detach" gives the node its own values -->
    <ValueTable v-if="boundStructure" class="card" :path="path" :values="structureValues" readonly :diags="[]"
                :title="t('Values from structure “{name}”', { name: effectiveStructure(data, valueOwner(path), boundStructure)?.title || boundStructure })">
      <template #actions>
        <button v-if="!readonly" class="small" :title="t('Give the node its own values instead of the structure')"
                @click="bindStructure('')">{{ t("Detach") }}</button>
      </template>
    </ValueTable>
    <section v-if="namedValues" class="card">
      <ValueTable :path="path" :values="namedRows" :hex="node?.value_format === 'hex'" readonly :diags="[]"
                  :title="t('Values from table “{name}”', { name: node.values })" />
      <p class="muted">
        {{ t("A table of value_tables, used by signals and flags: {n}. It is edited in the YAML tab.",
             { n: namedValues.users }) }}
        <button v-if="namedValues.line !== null" class="small" @click="openNamedTable">{{ t("Open in YAML") }}</button>
      </p>
    </section>
    <ValueTable v-else-if="showValues && !boundStructure" class="card" :path="path" :values="node?.values" :hex="node?.value_format === 'hex'"
                :readonly="readonly" :diags="diags">
      <template #actions>
        <StructureImport v-if="!readonly" :options="structureOptions" @pick="bindStructure" />
      </template>
    </ValueTable>
    <FlagsTable v-if="showFlags && !boundStructure" class="card" :path="path" :flags="node?.flags" :readonly="readonly" :diags="diags"
                :field-length="rsignal?.bit_length ?? null">
      <template #actions>
        <StructureImport v-if="!readonly" :options="structureOptions" @pick="bindStructure" />
      </template>
    </FlagsTable>

    <!-- A device: what it transmits (to whom) and what it receives (from whom), in one list -->
    <section v-if="kind === 'device'" class="card">
      <h3>
        {{ t("Exchange") }} <span class="muted">{{ exchangeTx.length + exchangeRx.length }}</span>
        <span class="card-actions">
          <button v-if="!readonly && canopen" class="small"
                  :title="sdoOn ? t('SDO frames of the device are added automatically while its dictionary has objects') : ''"
                  @click="toggleSdo">{{ sdoOn ? t("Disable SDO") : t("Enable SDO") }}</button>
          <button v-if="!readonly" class="small" @click="addFrame(path)">+ {{ t("Frame") }}</button>
        </span>
      </h3>
      <table class="list exchange">
        <thead><tr><th>ID</th><th>{{ t("Frame") }}</th><th v-if="canopen">{{ t("Type") }}</th><th>{{ t("Peer") }}</th>
          <th>{{ canopen ? t("Objects") : t("Signals") }}</th><th>{{ t("Description") }}</th><th v-if="!readonly"></th></tr></thead>
        <tbody>
          <tr class="grp tx"><td :colspan="canopen ? 7 : 6">
            <span class="gi"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8h9M8 4.5 11.5 8 8 11.5M13.5 3v10" /></svg>
              {{ t("Transmits") }} <span class="muted">{{ exchangeTx.length }}</span></span></td></tr>
          <tr v-if="!exchangeTx.length" class="none"><td :colspan="canopen ? 7 : 6" class="muted">{{ t("No frames.") }}</td></tr>
          <tr v-for="f in exchangeTx" :key="'t' + f.name" class="clickable" @click="openNode(f.path, $event)">
            <td class="mono">{{ f.id }}</td><td><button type="button" class="node-link" :data-open="pathKey(f.path)"><SepText :text="f.label" /></button><span v-if="f.label !== f.name" class="ident">{{ f.name }}</span></td>
            <td v-if="canopen">{{ f.type }}</td>
            <td><template v-if="f.peers.length"><span class="muted">{{ t("to") }}</span> {{ f.peers.join(", ") }}</template><span v-else class="muted">—</span></td>
            <td>{{ f.n }}</td><td>{{ f.desc }}</td>
            <td v-if="!readonly" class="act"><button v-if="!f.foreign && !isSdo(f.type)" class="icon danger" :title="t('Delete')" :aria-label="t('Delete')"
                                                  @click.stop="removeNode(f.path)"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></td>
          </tr>
          <tr class="grp rx"><td :colspan="canopen ? 7 : 6">
            <span class="gi"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3v10M5 8h8.5M10 4.5 13.5 8 10 11.5" /></svg>
              {{ t("Receives") }} <span class="muted">{{ exchangeRx.length }}</span></span></td></tr>
          <tr v-if="!exchangeRx.length" class="none"><td :colspan="canopen ? 7 : 6" class="muted">{{ t("The device is not a receiver of any frame.") }}</td></tr>
          <tr v-for="f in exchangeRx" :key="'r' + f.name" class="clickable" @click="openNode(f.path, $event)">
            <td class="mono">{{ f.id }}</td><td><button type="button" class="node-link" :data-open="pathKey(f.path)"><SepText :text="f.label" /></button><span v-if="f.label !== f.name" class="ident">{{ f.name }}</span></td>
            <td v-if="canopen">{{ f.type }}</td>
            <td><span class="muted">{{ t("from") }}</span> {{ f.peer }}</td>
            <td>{{ resolvedFrames.get(pathKey(f.path))?.signals.length ?? 0 }}</td><td>{{ f.desc }}</td>
            <td v-if="!readonly" class="act">
              <button v-if="f.foreign" class="icon danger" :title="t('Stop receiving (remove from receivers)')" :aria-label="t('Stop receiving (remove from receivers)')"
                      @click.stop="stopReceiving(f.path, node.name)"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
              <button v-else-if="!isSdo(f.type)" class="icon danger" :title="t('Delete')" :aria-label="t('Delete')"
                      @click.stop="removeNode(f.path)"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- A bus: its devices (and what each sends and receives), then its own frames -->
    <section v-if="kind === 'bus'" class="card">
      <h3>
        {{ t("Devices") }} <span class="muted">{{ devices.length }}</span>
        <span v-if="!readonly" class="card-actions">
          <button class="small" @click="addDevice(path)">+ {{ t("Device") }}</button>
          <button class="small" :title="t('A device in a file of its own, which the map includes')"
                  @click="addDeviceInFile(path)">+ {{ t("Device in a new file") }}</button>
        </span>
      </h3>
      <table v-if="devices.length" class="list">
        <thead><tr><th>{{ t("Device") }}</th><th>{{ t("Address") }}</th><th>{{ t("Transmits") }}</th><th>{{ t("Receives") }}</th></tr></thead>
        <tbody>
          <tr v-for="(d, i) in devices" :key="i" class="clickable" @click="openNode([...path, 'devices', i], $event)">
            <td><button type="button" class="node-link" :data-open="pathKey([...path, 'devices', i])"><SepText :text="displayName(d, lang)" /></button><span v-if="d.name" class="ident">{{ d.name }}</span></td>
            <td class="mono">{{ d.node_id != null ? hex(d.node_id, 2) : d.address != null ? hex(d.address, 2) : "—" }}</td>
            <td><span class="dir tx"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8h9M8 4.5 11.5 8 8 11.5M13.5 3v10" /></svg></span> {{ deviceStats[i]?.sends ?? 0 }}</td>
            <td><span class="dir rx"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3v10M5 8h8.5M10 4.5 13.5 8 10 11.5" /></svg></span> {{ deviceStats[i]?.receives ?? 0 }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">{{ t("No devices.") }}</p>
    </section>
    <section v-if="kind === 'bus'" class="card">
      <h3>
        {{ t("Frames") }} <span class="muted">{{ busFrames.length }}</span>
        <span class="card-actions">
          <button v-if="!readonly" class="small" @click="addFrame(path)">+ {{ t("Frame") }}</button>
        </span>
      </h3>
      <table v-if="busFrames.length" class="list">
        <thead><tr><th>ID</th><th>{{ t("Frame") }}</th><th v-if="canopen">{{ t("Type") }}</th><th>{{ t("Sender") }}</th>
          <th>{{ canopen ? t("Objects") : t("Signals") }}</th><th>{{ t("Description") }}</th><th v-if="!readonly"></th></tr></thead>
        <tbody>
          <tr v-for="f in busFrames" :key="f.id + f.name" class="clickable" @click="openNode(f.path, $event)">
            <td class="mono">{{ f.id }}</td><td><button type="button" class="node-link" :data-open="pathKey(f.path)"><SepText :text="f.label" /></button><span v-if="f.label !== f.name" class="ident">{{ f.name }}</span></td>
            <td v-if="canopen">{{ f.type }}</td><td>{{ f.sender }}</td>
            <td>{{ f.n }}</td><td>{{ f.desc }}</td>
            <td v-if="!readonly" class="act"><button v-if="f.own && !isSdo(f.type)" class="icon danger" :title="t('Delete')" :aria-label="t('Delete')"
                                                  @click.stop="removeNode(f.path)"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg></button></td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">{{ t("No frames.") }}</p>
    </section>
    <section v-if="docOverview" class="card">
      <h3>
        {{ t("Buses") }} <span class="muted">{{ buses.length }}</span>
        <span v-if="!readonly" class="card-actions">
          <button class="small" @click="addBus()">+ {{ t("Bus") }}</button>
        </span>
      </h3>
      <table v-if="buses.length" class="list">
        <thead><tr><th>{{ t("Bus") }}</th><th>{{ t("Protocol") }}</th><th>{{ t("Devices") }}</th><th>{{ t("Frames") }}</th></tr></thead>
        <tbody>
          <tr v-for="b in buses" :key="b.name" class="clickable" @click="openNode(b.path, $event)">
            <td><button type="button" class="node-link" :data-open="pathKey(b.path)"><SepText :text="b.label" /></button><span v-if="b.label !== b.name" class="ident">{{ b.name }}</span></td><td>{{ b.protocol }}</td>
            <td>{{ b.devices }}</td><td>{{ b.frames }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">{{ t("No buses.") }}</p>
    </section>

    <!-- The revision history is a separate node of the tree: the latest entries here -->
    <section v-if="docOverview" class="card">
      <h3>
        {{ t("Revision history") }} <span class="muted">{{ history.length }}</span>
        <span class="card-actions"><button class="small" :data-open="pathKey(HISTORY_PATH)" @click="openNode(HISTORY_PATH, $event)">{{ t("Open history") }}</button></span>
      </h3>
      <RevisionTimeline v-if="history.length" :entries="history" :limit="2" />
      <p v-else class="muted">{{ t("No entries yet.") }}</p>
    </section>
    </div>
    <div :class="wide ? 'ne-side' : 'ne-plain'">
    <!-- An SDO frame has no properties: anyone may send requests, its layout is the standard one -->
    <section v-if="kind !== 'history' && kind !== 'objects' && !isSdoFrame && !docPdf" ref="propsCard" class="card" :class="{ insp: wide }">
      <div v-if="wide" class="insp-title" tabindex="-1">{{ t("Properties") }}
        <span v-if="workspace && away.propsBelow" class="jumps">
          <button v-if="objectPage" type="button" class="small" :class="{ away: away.back }" :title="objectPage.back + ' (Esc)'"
                  @click="goUp(objectPage.parent, $event, true)"><Icon name="back" />{{ objectPage.back }}</button>
          <button type="button" class="small" :class="{ away: away.layout }" @click="jumpToLayout"><Icon name="up" />{{ t("Layout") }}</button>
        </span>
      </div>
      <h3 v-else>{{ t("Properties") }} <span v-if="hasRequired" class="muted req-note"><span class="req">*</span> {{ t("— required field") }}</span></h3>
      <!-- One row per section: its name on the left, its fields in a grid on the right (short fields take one
           column, the others two, texts the whole row) -->
      <div class="form-rows">
        <div v-for="(sec, i) in sections" :key="sec.title ?? ''" class="form-row" :class="{ acc: accordion, open: accordion && isOpen(sec.title) }">
          <h4 v-if="!wide || accordion" class="form-section">
            <button v-if="accordion" type="button" class="sec-toggle" :aria-expanded="isOpen(sec.title)" @click="toggleSection(sec.title)">
              <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
              <span class="nm">{{ t(sec.title ?? "General") }}</span>
              <span v-if="!isOpen(sec.title)" class="sum">{{ sectionSummary(sec) }}</span>
            </button>
            <template v-else>{{ t(sec.title ?? "General") }}</template>
          </h4>
          <div v-show="!accordion || isOpen(sec.title)" class="form-grid" :class="{ pair: sec.fields.length === 2 && sec.fields.every((f) => f.wide) }">
            <!-- RX frame: pick a frame of another device instead of it -->
            <label v-if="i === 0 && rxSources.length && !readonly" class="field">
              <span class="field-label"><HelpTip :text="UI_HELP.source" />{{ t("Frame of another device") }}</span>
              <select value="" @change="setSource">
                <option value="">{{ t("none — the frame is described here") }}</option>
                <option v-for="o in rxSources" :key="o.key" :value="o.key">{{ o.label }}</option>
              </select>
              <span class="field-hint">{{ t("the device receives a frame described at its sender") }}</span>
            </label>

            <!-- position of the signal -->
            <template v-if="sec.custom === 'position' && rsignal">
              <label class="field half" :class="worstLevel([...wholeDiags, ...startDiags])">
                <span class="field-label"><HelpTip :text="describe('signal', 'start_bit') ?? ''" />{{ t("Start bit (LSB)") }}</span>
                <input class="mono" :value="rsignal.start_bit" :readonly="readonly || rsignal.synthetic" @change="setLayout('start_bit', $event)" />
                <span v-if="inputErrors.start_bit" class="field-msg error">{{ inputErrors.start_bit }}</span>
                <span v-for="d in startDiags" :key="d.code + d.message" class="field-msg" :class="d.level">{{ d.message }}</span>
              </label>
              <label class="field half" :class="worstLevel([...wholeDiags, ...lengthDiags])">
                <span class="field-label"><HelpTip :text="describe('signal', 'bit_length') ?? ''" />{{ t("Length, bits") }}</span>
                <input class="mono" :value="rsignal.bit_length" :readonly="readonly || rsignal.synthetic" @change="setLayout('bit_length', $event)" />
                <span v-if="inputErrors.bit_length" class="field-msg error">{{ inputErrors.bit_length }}</span>
                <span v-for="d in [...wholeDiags, ...lengthDiags]" :key="d.code + d.message" class="field-msg" :class="d.level">{{ d.message }}</span>
              </label>
              <div class="field position-hint">
                <span class="field-hint">
                  {{ t("bytes {bytes}, bits {bits}", {
                    bytes: rangeLabel(Math.floor(Math.min(...rsignal.occupied) / 8), Math.floor(Math.max(...rsignal.occupied) / 8)),
                    bits: rangeLabel(Math.min(...rsignal.occupied), Math.max(...rsignal.occupied)) }) }}
                </span>
              </div>
            </template>

            <!-- transmission mode of the frame -->
            <template v-if="sec.custom === 'transmission'">
              <label class="field" :class="txCyclic ? '' : worstLevel(txDiags)">
                <span class="field-label"><HelpTip :text="UI_HELP.mode" />{{ t("Transmission") }}</span>
                <select :value="txMode" :disabled="readonly" @change="setMode">
                  <option value="">{{ t("not set") }}</option>
                  <option value="cyclic">{{ t("cyclic") }}</option>
                  <option value="cyclic_event">{{ t("cyclic and on event") }}</option>
                  <option value="event">{{ t("on event") }}</option>
                  <option value="on_request">{{ t("on request") }}</option>
                </select>
                <template v-if="!txCyclic">
                  <span v-for="d in txDiags" :key="d.code + d.message" class="field-msg" :class="d.level">{{ d.message }}</span>
                </template>
              </label>
              <label v-if="txCyclic" class="field half" :class="worstLevel(txDiags)">
                <span class="field-label"><HelpTip :text="describe('frame', 'cycle_ms') ?? ''" />{{ t("Period, ms") }}</span>
                <input class="mono" :value="txCycle ?? ''" :readonly="readonly" @change="setCycle" />
                <span v-if="inputErrors.cycle_ms" class="field-msg error">{{ inputErrors.cycle_ms }}</span>
                <span v-for="d in txDiags" :key="d.code + d.message" class="field-msg" :class="d.level">{{ d.message }}</span>
              </label>
            </template>

            <FieldInput v-for="def in sec.fields" :key="path.join('/') + def.key" :def="def" :value="shownValue(def)"
                        :options="def.shownOptions" :path="fieldPath(def)" :required="def.isRequired"
                        :diags="fieldDiags(def)" :readonly="readonly"
                        :placeholder="placeholderFor(def)"
                        @commit="(v, at) => commit(def, v, at)" />
          </div>
        </div>
        <!-- Multiplexing of the frame: the selector among its signals (#149); each switched signal names its
             selector values in its own form -->
        <div v-if="muxControl" class="form-row" :class="{ acc: accordion, open: accordion && isOpen('Multiplexing') }">
          <h4 class="form-section">
            <button v-if="accordion" type="button" class="sec-toggle" :aria-expanded="isOpen('Multiplexing')" @click="toggleSection('Multiplexing')">
              <svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
              <span class="nm">{{ t("Multiplexing") }}</span>
              <span v-if="!isOpen('Multiplexing')" class="sum">{{ muxSummary }}</span>
            </button>
            <template v-else>{{ t("Multiplexing") }}</template>
          </h4>
          <div v-show="!accordion || isOpen('Multiplexing')" class="form-grid">
            <label class="field">
              <span class="field-label"><HelpTip :text="UI_HELP.mux" />{{ t("Selector (mux)") }}</span>
              <select :value="muxControl.selector" :disabled="readonly" @change="setSelector">
                <option value="">{{ t("off — no multiplexing") }}</option>
                <option v-for="o in muxControl.options" :key="o.key" :value="o.key">{{ o.label }}</option>
              </select>
              <span v-if="muxControl.selector" class="field-hint">
                {{ t("sent at certain selector values: {n}", { n: muxControl.switched }) }}</span>
              <span v-else-if="!muxControl.options.length" class="field-hint">
                {{ t("the selector is a signal or a bit field's field with a value table") }}</span>
            </label>
          </div>
        </div>
      </div>
      <p v-if="wide && hasRequired" class="muted req-note"><span class="req">*</span> {{ t("— required field") }}</p>
    </section>

    <DocumentRequisites v-if="docPdf" />
    <HistoryEditor v-if="kind === 'history' || kind === 'revision'" :path="path" />

    </div>
    </div>

    </template>
  </div>
</template>
