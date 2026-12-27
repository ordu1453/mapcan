import type { Level } from "./types";

/** Outline icons of the message levels (16x16, stroke): one weight and width for the tree and the Validation panel. */
export const LEVEL_ICONS: Record<Level, string> = {
  error: "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4",
  warning: "M8 2.2l6.2 11H1.8zM8 6.6v3M8 11.6v.1",
  info: "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM8 7.2v3.6M8 5v.1",
};
