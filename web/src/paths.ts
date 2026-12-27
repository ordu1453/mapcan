/** A long folder keeps its last two names: the file name matters more than C:\Users\…; the full path goes in the tooltip. */
export function shortDir(dir: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  const parts = dir.split(/[\\/]/).filter(Boolean);
  return parts.length <= 3 ? dir : `…${sep}${parts.slice(-2).join(sep)}`;
}
