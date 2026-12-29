// What only the app window has (pywebview, mapcan app), not a browser: the system file dialogs, the title of the window
// and, on Windows, the title bar, which the top bar of the page takes the place of (src/mapcan/titlebar.py).
import { reactive } from "vue";

type WindowCommand = "minimize" | "maximize" | "restore" | "close" | "resize-top";
interface PywebviewApi {
  pick_file(mode: "open" | "save", directory: string, filename: string, types: "yaml" | "dbc"): Promise<string | null>;
  set_title(title: string): Promise<void>;
  window_state(): Promise<{ custom: boolean; maximized: boolean }>;
  window_command(name: WindowCommand): Promise<void>;
}

function nativeApi(): PywebviewApi | null {
  const api = (window as unknown as { pywebview?: { api?: Partial<PywebviewApi> } }).pywebview?.api;
  return api?.pick_file ? (api as PywebviewApi) : null;
}

export const hasNativeDialog = (): boolean => nativeApi() !== null;

export async function nativePick(mode: "open" | "save", directory: string, filename: string,
                                 types: "yaml" | "dbc" = "yaml"): Promise<string | null> {
  const api = nativeApi();
  return api ? api.pick_file(mode, directory, filename, types) : null;
}

/** The title of the page and of the app window, which does not follow the page by itself. */
export function setTitle(title: string): void {
  document.title = title;
  void nativeApi()?.set_title(title);
}

/** The window without a title bar of the system: the page has its buttons (custom), one of them depends on maximized. */
export const appWindow = reactive({ custom: false, maximized: false });
export const windowCommand = (name: WindowCommand): void => void nativeApi()?.window_command(name);

async function refreshWindow(): Promise<void> {
  const state = await nativeApi()?.window_state();
  if (state) Object.assign(appWindow, state);
}
// The methods of the window appear after the page has loaded, maybe after the map was opened
window.addEventListener("pywebviewready", () => {
  void nativeApi()?.set_title(document.title);
  void refreshWindow();
});
// Maximized or restored, also by the system (a double click on the bar, Win+arrows): the size of the page changes
let resized = 0;
window.addEventListener("resize", () => {
  if (!appWindow.custom) return;
  window.clearTimeout(resized);
  resized = window.setTimeout(refreshWindow, 60);
});
