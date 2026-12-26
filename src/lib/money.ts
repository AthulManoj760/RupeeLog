/**
 * Integer-paise money helpers. Zero float storage or drift.
 * 1 INR = 100 paise.
 */

export function inrToPaise(input: string | number): number {
  const cleaned = String(input ?? "")
    .replace(/[₹,\s]/g, "")
    .trim();
  if (!cleaned) return 0;
  const match = cleaned.match(/^([+-])?(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) {
    const fallback = Number(cleaned);
    if (!Number.isFinite(fallback)) return 0;
    return Math.round(fallback * 100);
  }
  const sign = match[1] === "-" ? -1 : 1;
  const rupees = Number(match[2]);
  const paiseStr = (match[3] ?? "").padEnd(2, "0").slice(0, 2);
  const paise = Number(paiseStr || "0");
  return sign * (rupees * 100 + paise);
}

export function paiseToInput(paise: number): string {
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const sign = paise < 0 ? "-" : "";
  return rem === 0 ? `${sign}${rupees}` : `${sign}${rupees}.${String(rem).padStart(2, "0")}`;
}

export function formatINR(paise: number, options?: { showPaise?: boolean; showSign?: boolean }): string {
  const intPaise = Math.trunc(paise || 0);
  const isNeg = intPaise < 0;
  const abs = Math.abs(intPaise);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;

  const formattedRupees = rupees.toLocaleString("en-IN");
  const showPaise = options?.showPaise ?? rem !== 0;
  const body = showPaise
    ? `${formattedRupees}.${String(rem).padStart(2, "0")}`
    : formattedRupees;

  if (isNeg) return `−₹${body}`;
  if (options?.showSign && intPaise > 0) return `+₹${body}`;
  return `₹${body}`;
}

export function paiseToExportStr(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(paise));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
