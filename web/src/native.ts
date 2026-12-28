// System file dialogs and the title of the window. Only in the app window (pywebview, mapcan app), not in a browser.

interface PywebviewApi {
  pick_file(mode: "open" | "save", directory: string, filename: string, types: "yaml" | "dbc"): Promise<string | null>;
  set_title(title: string): Promise<void>;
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
// The methods of the window appear after the page has loaded, maybe after the map was opened
window.addEventListener("pywebviewready", () => void nativeApi()?.set_title(document.title));
