/** Midnight in Africa/Lagos, as a UTC instant. Matches public.wat_day_start. */
export function watDayStart(now = new Date()): Date {
  const lagos = new Date(now.getTime() + 60 * 60 * 1000);
  const midnight = Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate());
  return new Date(midnight - 60 * 60 * 1000);
}

export function toIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function currentWeekStart(today = new Date()): string {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const weekday = date.getDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
  date.setDate(date.getDate() + mondayOffset);
  return toIsoDate(date);
}

export function weekRangeLabel(weekStartIso: string): string {
  const start = new Date(`${weekStartIso}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const startLabel = start.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const endLabel = end.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  return `${startLabel}–${endLabel} · All games`;
}

export function weekEndsLabel(weekStartIso: string, today = new Date()): string {
  const start = new Date(`${weekStartIso}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  const ms = end.getTime() - today.getTime();
  const hours = Math.max(0, Math.floor(ms / 36e5));
  const days = Math.floor(hours / 24);
  return `Ends in ${days}d ${hours % 24}h`;
}

export function joinedLabel(iso: string): string {
  const date = new Date(iso);
  const month = date.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return `Joined ${month}`;
}

export function exclusionUntil(exclusion: "24h" | "7d" | "6m", from = new Date()): string {
  const date = new Date(from);
  if (exclusion === "24h") {
    date.setHours(date.getHours() + 24);
  } else if (exclusion === "7d") {
    date.setDate(date.getDate() + 7);
  } else {
    date.setMonth(date.getMonth() + 6);
  }
  return date.toISOString();
}

export function isExcludedUntil(iso: string | null, now = new Date()): boolean {
  if (!iso) {
    return false;
  }
  return new Date(iso).getTime() > now.getTime();
}
