/**
 * Single canonical date format across the entire app: "26 Dec 2026".
 * Months use "Dec 2026". Storage uses ISO "YYYY-MM-DD".
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function currentMonthKey(): string {
  return todayISO().slice(0, 7);
}

export function prevMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** Canonical display format everywhere: "26 Dec 2026" */
export function formatDate(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Canonical month display format: "Dec 2026" */
export function formatMonth(monthKey: string): string {
  if (!monthKey || monthKey.length < 7) return monthKey;
  const [y, m] = monthKey.slice(0, 7).split("-").map(Number);
  if (!y || !m) return monthKey;
  return `${MONTHS[m - 1]} ${y}`;
}

export function formatShortMonth(monthKey: string): string {
  const [, m] = monthKey.slice(0, 7).split("-").map(Number);
  return m ? MONTHS[m - 1] : monthKey;
}

export function daysLeftInMonth(todayIso = todayISO()): number {
  const [y, m, d] = todayIso.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return Math.max(1, lastDay - d + 1);
}

export function shiftDateDays(iso: string, deltaDays: number): string {
  const dt = parseISODate(iso);
  dt.setDate(dt.getDate() + deltaDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function groupTransactionsByDate<T extends { occurred_on: string }>(items: T[]): Array<{ date: string; label: string; items: T[] }> {
  const map = new Map<string, T[]>();
  const sorted = [...items].sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
  for (const item of sorted) {
    const key = item.occurred_on.slice(0, 10);
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }
  return Array.from(map.entries()).map(([date, group]) => ({
    date,
    label: formatDate(date),
    items: group,
  }));
}
