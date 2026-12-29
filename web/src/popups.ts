// Keys of the pop-up menus and the tabs, for all of them in one place: a menu is an element with one of the classes
// below next to its button, whose click opens and closes it. A menu without a button (the one of the tree, opened with
// the right button of the mouse) gets a "dismiss" event instead, and closes itself.

const MENUS = ".dropdown, .structure-import-menu";
const openMenu = () => document.querySelector<HTMLElement>(MENUS);
const triggerOf = (menu: Element | null | undefined) => menu?.parentElement?.querySelector<HTMLElement>(":scope > button") ?? null;
const shown = (el: HTMLElement) => el.offsetParent !== null;
const rowsOf = (menu: Element) => [...menu.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]")].filter(shown);

/** The control to go back to after what was opened from `el`: a row of a menu is gone by then, its button is not. */
export function returnTarget(el: Element | null): HTMLElement | null {
  const trigger = triggerOf(el?.closest(MENUS));
  return trigger ?? (el as HTMLElement | null);
}

function onKey(e: KeyboardEvent): void {
  const target = e.target as HTMLElement;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tab = target.closest<HTMLElement>("[role=tab]");
  if (tab && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
    const tabs = [...tab.closest("[role=tablist]")!.querySelectorAll<HTMLElement>("[role=tab]")];
    const next = tabs[(tabs.indexOf(tab) + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    e.preventDefault();
    next.focus();
    next.click();
    return;
  }
  const menu = openMenu();
  // The menu bar: Left and Right go to the next menu, and open it if one is open
  const bar = (menu ? triggerOf(menu) : target)?.closest(".menubar");
  if (bar && (e.key === "ArrowRight" || e.key === "ArrowLeft") && !target.matches("select, input")) {
    const names = [...bar.querySelectorAll<HTMLElement>(":scope > .menu > button")];
    const at = names.indexOf((menu ? triggerOf(menu) : target)!);
    const next = names[(at + (e.key === "ArrowRight" ? 1 : -1) + names.length) % names.length];
    e.preventDefault();
    next.focus();
    if (menu) {
      next.click();
      startAt(next);
    }
    return;
  }
  if (!menu) return;
  if (e.key === "Escape") {
    // The menu alone closes: the page or the dialog under it does not take this Esc
    e.preventDefault();
    e.stopPropagation();
    const trigger = triggerOf(menu);
    if (!trigger) {
      menu.dispatchEvent(new CustomEvent("dismiss"));
      return;
    }
    const back = returnTarget(menu.firstElementChild);
    trigger.click();
    back?.focus();
    return;
  }
  // The arrows belong to a list or a field inside the menu while it has the focus
  if (target.matches("select, input, textarea") || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const rows = rowsOf(menu);
  if (!rows.length || !(menu.contains(target) || target === triggerOf(menu) || target === document.body)) return;
  e.preventDefault();
  const at = rows.indexOf(target);
  const next = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1
    : e.key === "ArrowDown" ? (at + 1) % rows.length : (at <= 0 ? rows.length : at) - 1;
  rows[next].focus();
}

/** The focus on the first row of the menu of `button`: after the button's own handler and the update of the page. */
function startAt(button: HTMLElement | null): void {
  window.setTimeout(() => {
    const menu = openMenu();
    if (menu && button && triggerOf(menu) === button) rowsOf(menu)[0]?.focus();
  });
}

/** A menu opened with Enter or Space starts at its first row; a click with the mouse leaves the focus where it is. */
function onClick(e: MouseEvent): void {
  if (e.detail !== 0 || !e.isTrusted) return;
  const button = (e.target as HTMLElement).closest<HTMLElement>("button");
  startAt(button);
}

export function installPopupKeys(): void {
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("click", onClick, true);
}
