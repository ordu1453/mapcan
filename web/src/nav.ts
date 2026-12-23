// Going between nodes from the keyboard: the focus follows to the heading of the opened node, and on the way back it
// returns to the control the node was opened with. With the mouse the focus stays where it is.

import { nextTick, watch } from "vue";
import { pathKey, samePath, startsWith } from "./model";
import { actions, resolvedFrames, store } from "./store";
import type { Path } from "./types";

/** A click made with Enter or Space on a button has no click count. */
const byKeyboard = (e: Event) => (e as MouseEvent).detail === 0;

/** Nodes opened from the keyboard on the way to the selected one, and where: the tree or the page, and the control's
 * data-open there (the page is rendered anew on the way back). */
interface Step { node: Path; scope: string; open: string }
let trail: Step[] = [];

/** The control the focus came to with Tab or on the way back, not with the mouse. */
let focused: Element | null = null;
let tabbing = false;
export function installFocusTracking(): void {
  window.addEventListener("keydown", (e) => { tabbing = e.key === "Tab"; }, true);
  window.addEventListener("pointerdown", () => { tabbing = false; focused = null; }, true);
  window.addEventListener("focusin", (e) => { focused = tabbing ? (e.target as Element) : null; }, true);
}

/** The focus is on another node than the selected one (a row of the tree or of a list): Delete is not for it. */
export function focusElsewhere(): boolean {
  if (!focused || focused !== document.activeElement) return false;
  const row = focused.closest(".tree-row");
  return row ? !row.classList.contains("selected") : focused.matches("[data-open]");
}

// A frame selected through a link (a receiver's, a sender's): from its signal the way back leads to the same link
let link: { frame: Path; via: string | null; sender: string | null } | null = null;
watch(() => ({ path: store.selected, via: store.selectedVia, sender: store.selectedSender }), (now, was) => {
  if (was.via || was.sender) link = { frame: was.path, via: was.via, sender: was.sender };
  if (link && (samePath(now.path, link.frame) || !startsWith(now.path, link.frame))) link = null;
  trail = trail.filter((s) => startsWith(now.path, s.node));
});

function focus(el: HTMLElement | null | undefined): void {
  if (!el) return;
  el.focus({ preventScroll: true });
  focused = el;
  // After the page has put its list back where it was
  requestAnimationFrame(() => el.scrollIntoView({ block: "nearest" }));
}
const heading = () => document.querySelector<HTMLElement>(".node-editor h2");

/** Open a node from a control with data-open, or from the row the control is in. */
export async function openNode(p: Path, e: Event, via: string | null = null, sender: string | null = null): Promise<void> {
  const keyboard = byKeyboard(e);
  const control = (e.target as Element | null)?.closest<HTMLElement>("[data-open]");
  actions.select(p, via, sender);
  if (!keyboard) return;
  if (control) {
    trail = [...trail.filter((s) => !samePath(s.node, p)),
      { node: p, scope: control.closest(".tree-panel") ? ".tree-panel" : ".node-editor", open: control.dataset.open! }];
  }
  await nextTick();
  if (!heading()) return;                   // the YAML tab
  document.querySelector(".content")?.scrollTo({ top: 0 });
  focus(heading());
}

/** Go to a node above the selected one by the path over the heading, or back by Esc and "Back to …": only these
 * return to a control in the tree too, the path leads to the page itself. */
export async function goUp(p: Path, e: Event, back = false): Promise<void> {
  const from = store.selected;
  const below = (n: Path) => samePath(p, ["document"]) || (n.length > p.length && startsWith(n, p));
  const step = trail.find((s) => below(s.node) && startsWith(from, s.node) && (back || s.scope === ".node-editor"));
  const keyboard = e instanceof KeyboardEvent ? !!step || !!focused : byKeyboard(e);
  const rf = link && samePath(link.frame, p) ? resolvedFrames.value.get(pathKey(p)) : undefined;
  const via = rf && link!.via && rf.receivers.includes(link!.via) ? link!.via : null;
  const sender = rf && link!.sender && rf.sender === link!.sender ? link!.sender : null;
  actions.select(p, via, sender);
  if (!keyboard) return;
  await nextTick();
  const control = step && document.querySelector<HTMLElement>(`${step.scope} [data-open="${CSS.escape(step.open)}"]`);
  focus(control || heading());
}
