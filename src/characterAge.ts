import type { Created } from "./types";

// How a character's creation date and age are written. The game has recorded
// when characters are made only since `before` (types.ts's Created), so an
// older one's age is given as at least the time since then, "2+ months".

const DAY = 86_400_000;
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

// The calendar months from one date to another, the last counted once it is
// complete.
function monthsBetween(from: Date, to: Date): number {
  const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
  return to.getDate() < from.getDate() ? months - 1 : months;
}

// Days up to two months, months up to two years, then years.
function amount(from: Date, to: Date): [number, string] {
  const days = Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY));
  const months = monthsBetween(from, to);
  if (months < 2) return [days, "day"];
  if (months < 24) return [months, "month"];
  return [Math.floor(months / 12), "year"];
}

// A bare date is that day wherever it is read, where Date takes it for
// midnight UTC, the evening before in the Americas.
const dayOf = (date: string) => new Date(`${date}T00:00:00`);

const written = (d: Date) => d.toLocaleDateString(undefined, { dateStyle: "medium" });

// "today", "12 days", "3 months", or "2+ months" for one older than the
// records.
export function characterAge(created: Created, now = new Date()): string {
  if ("before" in created) {
    const [n, unit] = amount(dayOf(created.before), now);
    return `${n}+ ${unit}s`;
  }
  const [n, unit] = amount(new Date(created.at), now);
  return n === 0 ? "today" : plural(n, unit);
}

// "12 days old", "2+ months old", or "created today".
export function ageLine(created: Created, now = new Date()): string {
  const age = characterAge(created, now);
  return age === "today" ? "created today" : `${age} old`;
}

// "Created 12 Dec 2026 (12 days old)", or "Created before 28 Sep 2026".
export function createdLine(created: Created, now = new Date()): string {
  if ("before" in created) return `Created before ${written(dayOf(created.before))}`;
  const age = characterAge(created, now);
  return `Created ${written(new Date(created.at))} (${age === "today" ? age : `${age} old`})`;
}

// The whole of it, for a tooltip.
export function createdTitle(created: Created): string {
  if ("before" in created) {
    return `${createdLine(created)}, when the game began to record when characters are made`;
  }
  return `Created ${new Date(created.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
}
