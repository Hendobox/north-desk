export function handleFromName(displayName: string, suffix = Math.random().toString(36).slice(2, 6)): string {
  const slug = displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 18);
  return `${slug || "player"}.${suffix}`;
}
