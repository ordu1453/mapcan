// Navigation in the plain tree of the map, the tree for the side bar, templates of new nodes.

import { hex } from "./bits";
import type { Diagnostic, Included, Level, Path, ResolvedFrame } from "./types";
import { t } from "./i18n";
import { nodeLines } from "./yamltext";

export type NodeKind = "document" | "history" | "revision" | "bus" | "device" | "objects" | "object" | "od_entry" | "frame"
  | "signal" | "flag" | "sdo" | "unknown";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Data = any;

export const pathKey = (p: Path): string => p.join("/");

/** Last element of the path of the object dictionary of a CANopen bus or device: its list `objects` in the map,
 * a page of the tree (#151). */
export const OBJECTS = "objects";

/** Path of the Revision history node: shown in the tree even if there are no entries yet. */
export const HISTORY_PATH: Path = ["document", "history"];

export function samePath(a: Path, b: Path): boolean {
  return a.length === b.length && a.every((x, i) => String(x) === String(b[i]));
}

export function startsWith(p: Path, prefix: Path): boolean {
  return prefix.length <= p.length && prefix.every((x, i) => String(x) === String(p[i]));
}

export function getAt(data: Data, path: Path): Data {
  let node = data;
  for (const el of path) {
    if (node === null || node === undefined) return undefined;
    node = node[el as any];
  }
  return node;
}

/** Kind of a node by the shape of its path. */
export function nodeKind(path: Path): NodeKind {
  const n = path.length;
  if (n === 0 || (n === 1 && path[0] === "document")) return "document";
  if (path[0] === "document" && path[1] === "history") {
    if (n === 2) return "history";
    if (n === 3 && typeof path[2] === "number") return "revision";
    return "unknown";
  }
  if (n === 2 && path[0] === "buses") return "bus";
  if (n === 3 && path[0] === "buses" && path[2] === OBJECTS) return "objects";
  if (n === 4 && path[2] === "devices") return "device";
  if (n === 5 && path[2] === "devices" && path[4] === OBJECTS) return "objects";
  // An object of the dictionary of a bus or a device, an entry of an object
  const od = path[2] === OBJECTS ? 2 : path[2] === "devices" && path[4] === OBJECTS ? 4 : -1;
  if (od > 0 && n === od + 2 && typeof path[od + 1] === "number") return "object";
  if (od > 0 && n === od + 4 && path[od + 2] === "entries" && typeof path[od + 3] === "number") return "od_entry";
  const tail = path[n - 2];
  if (tail === "frames") return "frame";
  if (tail === "signals") return "signal";
  if (tail === "flags") return "flag";
  if (tail === "sdo") return "sdo";
  return "unknown";
}

/** The nearest tree node a diagnostic's path belongs to. */
export function ownerPath(path: Path): Path {
  for (let n = path.length; n > 0; n--) {
    const p = path.slice(0, n);
    const k = nodeKind(p);
    if (k !== "unknown" && !(k === "document" && n > 1)) return p;
  }
  return ["document"];
}

export function framePathOf(path: Path): Path | null {
  for (let n = path.length; n >= 2; n--) {
    if (path[n - 2] === "frames") return path.slice(0, n);
  }
  return null;
}

/** Canonical path of a frame, signal or flag, by which it is referred to from outside the map:
 * "bus.frame.signal.flag" (docs/format.md, `ref` of the resolved frames). The device is not in it: frame names are
 * unique on the bus. Null for other nodes and while a name is missing. */
export function canonicalPath(data: Data, path: Path): string | null {
  const kind = nodeKind(path);
  if (kind !== "frame" && kind !== "signal" && kind !== "flag") return null;
  const names: string[] = [];
  for (let n = 2; n <= path.length; n += 2) {
    if (path[n - 2] === "devices") continue;
    const name = getAt(data, path.slice(0, n))?.name;
    if (typeof name !== "string" || !name) return null;
    names.push(name);
  }
  return names.join(".");
}

// ------------------------------------------------------------------ text

export function txt(v: unknown, lang = "ru"): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "object") {
    const o = v as Record<string, string>;
    return o[lang] ?? Object.values(o).find((x) => x) ?? "";
  }
  return String(v);
}

// ------------------------------------------------------------------ tree

/** A signal of a frame (an object on a CANopen bus) that a search can find. */
export interface TreeSignal {
  key: string;
  path: Path;
  label: string;
  /** The identifier, if the label is the title. */
  ident: string;
  hint: string;
  search: string;
}

export interface TreeNode {
  frameGroup?: "tx" | "rx";
  key: string;
  path: Path;
  kind: NodeKind;
  label: string;
  sub: string;
  /** The tooltip of sub (a bus: what its estimated load is, or why there is none). */
  subHint?: string;
  /** The second line of a bus, device or frame in the tree: what is inside (frames, signals, devices). */
  meta?: string;
  /** A bus: its bit rate, the identifier on the second line (a device and a frame show sub there). */
  ident?: string;
  children: TreeNode[];
  search: string;
  /** A frame: its signals, which the tree shows only while a search finds them (not under a link to the frame). */
  signals?: TreeSignal[];
  dir?: string | null;   // for frames: tx / rx / null (broadcast)
  /** A link to a frame of another device that the device receives (path is the original's path); the value is the sender. */
  from?: string;
  /** For a link, the name of the receiving device it is under. */
  receiver?: string;
  /** A link to a frame the device sends that is described at its receiver (path is the original's path); the
   * value is the receiver's label. */
  to?: string;
  /** For such a link, the name of the sending device it is under. */
  sender?: string;
  /** The node is described in an included file (include): its path relative to the map. */
  file?: string;
  /** The node is added by an included file as a whole (its descendants have file too). */
  fileRoot?: boolean;
}

/** A link to a frame described at another device (received, or sent and described at the receiver). */
export function isLink(n: TreeNode): boolean {
  return n.from !== undefined || n.to !== undefined;
}

/** Included file the node is described in; null for a node of the main file. */
export function includedFile(included: Included[] | undefined, path: Path): string | null {
  for (const r of included ?? []) if (startsWith(path, r.path)) return r.file;
  return null;
}

/** The file a node of the map is written in (null: the map) and its path there. */
export function localPath(included: Included[] | undefined, path: Path): { file: string | null; path: Path } {
  let best: Included | null = null;
  for (const r of included ?? []) if (startsWith(path, r.path) && (!best || r.path.length > best.path.length)) best = r;
  return best ? { file: best.file, path: [...(best.local ?? best.path), ...path.slice(best.path.length)] }
    : { file: null, path };
}

/** The opposite of localPath: the path in the map of the node at `path` of `file` (null: the map); null if the
 * node is not a node of the map (a bus of an included file that only extends a bus of the map). */
export function mergedPath(included: Included[] | undefined, file: string | null, path: Path): Path | null {
  if (file === null) return path;
  let best: Included | null = null;
  for (const r of included ?? []) {
    const local = r.local ?? r.path;
    if (r.file === file && startsWith(path, local) && (!best || local.length > (best.local ?? best.path).length)) best = r;
  }
  return best ? [...best.path, ...path.slice((best.local ?? best.path).length)] : null;
}

/** Data of the map together with the included files, for the tree and for viewing their nodes. */
export function viewOf(s: { data: Data; included_buses?: Data[] | null } | null | undefined): Data {
  if (!s?.data) return null;
  return s.included_buses ? { ...s.data, buses: s.included_buses } : s.data;
}

function markIncluded(nodes: TreeNode[], included: Included[]): void {
  for (const n of nodes) {
    const file = !isLink(n) ? includedFile(included, n.path) : null;
    if (file) {
      n.file = file;
      n.fileRoot = included.some((r) => samePath(r.path, n.path));
    }
    markIncluded(n.children, included);
  }
}

export function frameSub(rf: ResolvedFrame | undefined): string {
  return rf ? hex(rf.can_id, rf.extended ? 8 : 3) : "";
}

// The data may not pass the schema (the YAML draft is applied while typing): an empty item "- " is null,
// a number instead of a list. The tree is built from what there is; an item without a name shows as "—".
const list = (v: unknown): Data[] => (Array.isArray(v) ? v.map(obj) : []);
const obj = (v: unknown): Data => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const nameOf = (v: Data): string => (v.name == null ? "—" : String(v.name));

/**
 * Label of a node in the tree: the title for people, the identifier only if there is no title.
 * A device has its abbreviation before the full name, if it is set.
 */
export function displayName(v: Data, lang: string): string {
  const title = txt(v?.title, lang) || nameOf(obj(v));
  return v?.short ? `${v.short} · ${title}` : title;
}

/** Short label of a device in references to it (sender, receivers): the abbreviation, else the full name. */
export function deviceLabel(v: Data, lang: string): string {
  return v?.short ? String(v.short) : txt(v?.title, lang) || nameOf(obj(v));
}

const signalsMeta = (f: Data, canopen: boolean): string => {
  const n = Array.isArray(f?.signals) ? f.signals.length : 0;
  return !n ? "" : canopen ? t("Objects: {n}", { n }) : t("Signals: {n}", { n });
};

/** What a frame is found by, the same at its sender and in the links to it: names, description, CAN ID (hex, decimal). */
const frameSearch = (f: Data, rf: ResolvedFrame | undefined, lang: string): string =>
  [f.name, txt(f.title, lang), txt(f.description, lang), rf?.can_id != null ? `${hex(rf.can_id)} ${rf.can_id}` : "",
    f.pgn != null ? hex(f.pgn, 4) : ""].join(" ").toLowerCase();

export function buildTree(data: Data, frames: Map<string, ResolvedFrame>, lang: string, included: Included[] = [],
  busLoads: Map<string, { load: string; note?: string }> = new Map()): TreeNode[] {
  const doc: TreeNode = {
    key: "document", path: ["document"], kind: "document", label: txt(data?.document?.title, lang) || t("Document"),
    sub: data?.document?.version ?? "", children: [], search: "",
  };
  const history = list(data?.document?.history);
  doc.children.push({
    key: pathKey(HISTORY_PATH), path: HISTORY_PATH, kind: "history", label: t("Revision history"),
    sub: history.length ? String(history.length) : "", search: `${t("Revision history").toLowerCase()} история изменений history`,
    children: history.map((h: Data, i: number) => ({
      key: pathKey([...HISTORY_PATH, i]), path: [...HISTORY_PATH, i], kind: "revision" as NodeKind,
      label: String(h?.version ?? "—"), sub: h?.date ? String(h.date) : "", children: [],
      search: [h?.version, h?.author, h?.github, ...(Array.isArray(h?.changes) ? h.changes : []).map((c: unknown) => txt(c, lang))]
        .filter(Boolean).join(" ").toLowerCase(),
    })),
  });
  const out: TreeNode[] = [doc];
  list(data?.buses).forEach((bus: Data, bi: number) => {
    const bp: Path = ["buses", bi];
    const canopen = isCanopen(bus);
    const bnode: TreeNode = {
      key: pathKey(bp), path: bp, kind: "bus", label: displayName(bus, lang), sub: busLoads.get(pathKey(bp))?.load ?? "",
      subHint: busLoads.get(pathKey(bp))?.note || undefined,
      ident: typeof bus.bitrate === "number" && bus.bitrate > 0 ? `${bus.bitrate / 1000} kbit/s` : "",
      children: [], search: `${bus.name} ${txt(bus.title, lang)}`.toLowerCase(),
    };
    const labelOf = (name: string | null | undefined) => {
      const d = list(bus.devices).find((x: Data) => x?.name === name);
      return d ? deviceLabel(d, lang) : name ?? "";
    };
    const frameNode = (f: Data, fp: Path): TreeNode => {
      const rf = frames.get(pathKey(fp));
      // A frame described at its receiver (sender: another device): the label names the sender, as a link does
      const fromOther = !!rf?.device && !!rf.sender && rf.sender !== rf.device;
      const fnode: TreeNode = {
        key: pathKey(fp), path: fp, kind: "frame",
        label: fromOther ? `${labelOf(rf!.sender)} · ${displayName(f, lang)}` : displayName(f, lang),
        sub: f.pgn != null ? `PGN ${hex(f.pgn, 4)}` : frameSub(rf), children: [],
        meta: signalsMeta(f, canopen),
        dir: rf?.device ? rf.direction : null,
        search: frameSearch(f, rf, lang),
        // Signals are reached from the frame, not from the traffic tree: only a search lists those it finds
        signals: list(f.signals).map((s: Data, si: number) => {
          const sp: Path = [...fp, "signals", si];
          const label = displayName(s, lang);
          const hint = txt(s.description, lang);
          return { key: pathKey(sp), path: sp, label, ident: s.name != null && label !== s.name ? String(s.name) : "", hint,
            search: [s.name, label, hint].join(" ").toLowerCase() };
        }),
      };
      return fnode;
    };
    list(bus.frames).forEach((f: Data, fi: number) => bnode.children.push(frameNode(f, [...bp, "frames", fi])));
    list(bus.devices).forEach((d: Data, di: number) => {
      const dp: Path = [...bp, "devices", di];
      const dnode: TreeNode = {
        key: pathKey(dp), path: dp, kind: "device", label: displayName(d, lang),
        sub: d.node_id != null ? hex(d.node_id, 2) : d.address != null ? `SA ${hex(d.address, 2)}` : "", children: [],
        search: [d.name, d.short ?? "", txt(d.title, lang)].join(" ").toLowerCase(),
      };
      list(d.frames).forEach((f: Data, fi: number) => dnode.children.push(frameNode(f, [...dp, "frames", fi])));
      // Frames of others that list the device among their receivers: links after its own frames
      for (const rf of frames.values()) {
        if (rf.path[1] !== bi || rf.device === d.name || !rf.receivers.includes(d.name)) continue;
        // The frame's title may not tell whose it is: the link's label names the sender
        const sender = list(bus.devices).find((x: Data) => x.name === rf.sender);
        const senderLabel = sender ? deviceLabel(sender, lang) : "";
        const frame = obj(getAt(data, rf.path));
        dnode.children.push({
          key: `${pathKey(dp)}/received:${pathKey(rf.path)}`, path: rf.path, kind: "frame",
          label: senderLabel ? `${senderLabel} · ${displayName(frame, lang)}` : displayName(frame, lang),
          sub: frameSub(rf), meta: signalsMeta(frame, canopen), children: [], dir: "rx", from: senderLabel || rf.sender || "", receiver: d.name,
          search: [frameSearch(frame, rf, lang), rf.sender ?? "", sender?.short ?? "", txt(sender?.title, lang)].join(" ").toLowerCase(),
        });
      }
      // Frames the device sends that are described at their receiver (sender: this device): links too, the label
      // names the device they are described at
      for (const rf of frames.values()) {
        if (rf.path[1] !== bi || !rf.device || rf.device === d.name || rf.sender !== d.name) continue;
        const ownerLabel = labelOf(rf.device);
        const frame = obj(getAt(data, rf.path));
        dnode.children.push({
          key: `${pathKey(dp)}/sent:${pathKey(rf.path)}`, path: rf.path, kind: "frame",
          label: `${ownerLabel} · ${displayName(frame, lang)}`, sub: frameSub(rf), meta: signalsMeta(frame, canopen), children: [], dir: "tx",
          to: ownerLabel, sender: d.name,
          search: [frameSearch(frame, rf, lang), rf.device, ownerLabel].join(" ").toLowerCase(),
        });
      }
      // Keep the object dictionary first; group frame links and definitions by direction, then numeric CAN ID.
      dnode.children.sort((a, b) => {
        if (a.kind !== "frame" || b.kind !== "frame") return a.kind === "frame" ? 1 : b.kind === "frame" ? -1 : 0;
        return Number(a.dir === "rx") - Number(b.dir === "rx")
          || (frames.get(pathKey(a.path))?.can_id ?? Infinity) - (frames.get(pathKey(b.path))?.can_id ?? Infinity);
      });
      let previous: string | undefined;
      const frameChildren = dnode.children.filter((c) => c.kind === "frame");
      for (const child of frameChildren) {
        const direction = child.dir === "rx" ? "rx" : "tx";
        if (direction !== previous) child.frameGroup = direction;
        previous = direction;
      }
      dnode.meta = frameChildren.length ? t("Frames: {n}", { n: frameChildren.length }) : "";
      bnode.children.push(dnode);
    });
    const devices = list(bus.devices).length;
    bnode.meta = devices ? t("Devices: {n}", { n: devices }) : "";
    out.push(bnode);
  });
  if (included.length) markIncluded(out, included);
  return out;
}

// ------------------------------------------------------------------ search in the tree

export interface TreeSearch {
  /** Keys of the rows shown: what is found and the nodes above it. */
  visible: Set<string>;
  /** Keys of the rows found, signals too: they are highlighted and counted, the nodes above them are not. */
  matched: Set<string>;
  /** The signals to list under a frame, by the key of the frame. */
  signals: Map<string, TreeSignal[]>;
}

/** Rows of the tree with all the words of the query; a link to a frame is a row of its own. The words may be shared
 * between a frame and its signal ("status voltage"), and between several signals: then the frame is what is found. */
export function searchTree(nodes: TreeNode[], query: string): TreeSearch | null {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return null;
  const out: TreeSearch = { visible: new Set(), matched: new Set(), signals: new Map() };
  const walk = (n: TreeNode, above: TreeNode[]): void => {
    const missing = terms.filter((w) => !(n.search.includes(w) || (w.startsWith("0x") && n.sub.toLowerCase() === w)));
    const signals = n.signals ?? [];
    // The signals have the words the frame itself does not have; all of them, if it has them all
    const need = missing.length ? missing : terms;
    let found = signals.filter((s) => need.every((w) => s.search.includes(w)));
    let self = !missing.length;
    if (found.length) found.forEach((s) => out.matched.add(s.key));
    else if (missing.length && missing.every((w) => signals.some((s) => s.search.includes(w)))) {
      self = true;
      found = signals.filter((s) => missing.some((w) => s.search.includes(w)));
    }
    if (self) out.matched.add(n.key);
    if (found.length) out.signals.set(n.key, found);
    if (self || found.length) [...above, n].forEach((x) => out.visible.add(x.key));
    n.children.forEach((c) => walk(c, [...above, n]));
  };
  nodes.forEach((n) => walk(n, []));
  return out;
}

// ------------------------------------------------------------------ object dictionary (#151)

/** The bus is CANopen (the protocol by default): its frames carry dictionary objects rather than signals. */
export const isCanopen = (bus: Data): boolean => (bus?.protocol ?? "canopen") === "canopen";

// ------------------------------------------------------------------ diagnostics by node

export function diagIndex(diags: Diagnostic[]): Map<string, Diagnostic[]> {
  const m = new Map<string, Diagnostic[]>();
  for (const d of diags) {
    const k = pathKey(ownerPath(d.node.length ? d.node : ["document"]));
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(d);
  }
  return m;
}

const RANK: Record<Level, number> = { error: 0, warning: 1, info: 2 };

export function worst(ds: Diagnostic[] | undefined): Level | null {
  if (!ds || !ds.length) return null;
  return ds.reduce((a, d) => (RANK[d.level] < RANK[a] ? d.level : a), "info" as Level);
}

// ------------------------------------------------------------------ new nodes

export function uniqueName(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  if (!set.has(base)) return base;
  for (let i = 2; ; i++) if (!set.has(`${base}_${i}`)) return `${base}_${i}`;
}

export function allFrameNames(bus: Data): string[] {
  const names: string[] = (bus.frames ?? []).map((f: Data) => f.name);
  for (const d of bus.devices ?? []) for (const f of d.frames ?? []) names.push(f.name);
  return names;
}

/** First free byte of the frame (for a new signal). */
/** First entirely free byte of the frame, or null if there is none. */
export function freeByte(rf: ResolvedFrame | undefined, dlc: number): number | null {
  const used = new Set<number>();
  for (const s of rf?.signals ?? []) for (const b of s.occupied) used.add(Math.floor(b / 8));
  for (let b = 0; b < dlc; b++) if (!used.has(b)) return b;
  return null;
}

export function nextFreeKey(values: Record<string, unknown> | undefined): number {
  const keys = Object.keys(values ?? {}).map(Number).filter((x) => !Number.isNaN(x));
  return keys.length ? Math.max(...keys) + 1 : 0;
}

// ------------------------------------------------------------------ flags of a bit field (#150)

/** A flag as placed in its field: first bit and length, in bits of the field. */
export interface FlagPlace {
  bit: number;
  bit_length?: number | null;
}

/** The flag `index` fits at `bit` with `length`: inside the field and over no other flag. */
export function flagFits(flags: FlagPlace[], index: number, bit: number, length: number, fieldLength: number): boolean {
  if (bit < 0 || length < 1 || bit + length > fieldLength) return false;
  return flags.every((f, i) => i === index || typeof f?.bit !== "number"
    || bit + length <= f.bit || f.bit + (f.bit_length ?? 1) <= bit);
}

/** New first bits of the flags `picked` moved by `delta` bits together; null if one would leave the field or land
 * on a flag that stays. */
export function shiftedFlags(flags: FlagPlace[], picked: number[], delta: number, fieldLength: number): number[] | null {
  const moved = flags.map((f, i) => (picked.includes(i) ? { ...f, bit: f.bit + delta } : f));
  return picked.every((i) => flagFits(moved, i, moved[i].bit, moved[i].bit_length ?? 1, fieldLength))
    ? picked.map((i) => moved[i].bit) : null;
}

// ------------------------------------------------------------------ named value tables

/** A table of value_tables that a signal or a flag refers to by name (#143). */
export interface NamedTable {
  /** Its rows as written, if the map itself has it (a table of an included file is not in the map's data). */
  values: Record<string, unknown> | null;
  /** The file it is written in, relative to the map (null: the map), and its line there, for the YAML tab. */
  file: string | null;
  line: number | null;
  /** Signals and flags that use it. */
  users: number;
}

export function namedTable(state: { data: Data; text: string; parts?: Record<string, string> }, view: Data,
                           name: string): NamedTable {
  const own = state.data?.value_tables?.[name];
  let file: string | null = null;
  let line = own != null ? nodeLines(state.text, ["value_tables", name])?.first ?? null : null;
  if (own == null) {
    for (const [f, text] of Object.entries(state.parts ?? {})) {
      const r = nodeLines(text, ["value_tables", name]);
      if (r) {
        [file, line] = [f, r.first];
        break;
      }
    }
  }
  let users = 0;
  for (const bus of view?.buses ?? []) {
    for (const frame of [...(bus?.frames ?? []), ...(bus?.devices ?? []).flatMap((d: Data) => d?.frames ?? [])]) {
      for (const s of frame?.signals ?? []) {
        if (s?.values === name) users++;
        for (const f of s?.flags ?? []) if (f?.values === name) users++;
      }
    }
  }
  return { values: own && typeof own === "object" ? own : null, file, line, users };
}
