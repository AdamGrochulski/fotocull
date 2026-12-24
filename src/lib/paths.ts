/**
 * Last path segment (folder name), for compact display.
 * Handles both Windows (\) and Unix (/) separators.
 */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

/** A path by its last two folders: "Photos / Conference 2026". */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 ? parts.slice(-2).join(" / ") : path;
}
