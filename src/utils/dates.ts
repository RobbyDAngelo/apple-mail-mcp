// AppleScript dates serialize via `as string` in the user's locale, e.g.:
//   "Tuesday, June 9, 2015 at 4:01:10 PM"
//   "Mon, Mar 1, 2026 at 1:39 AM"
// Node's `Date.parse` rejects the leading weekday and the " at " separator.
// Normalize these forms (and a few near-cousins) before delegating to Date.parse.

const WEEKDAY = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,\s*/i;

export function parseAppleDate(input: string): number {
  if (!input) return NaN;
  const cleaned = input.replace(WEEKDAY, "").replace(/\s+at\s+/i, " ").trim();
  const t = Date.parse(cleaned);
  if (!Number.isNaN(t)) return t;
  // Fallback: try the original input verbatim (newer macOS sometimes
  // emits ISO-ish strings that don't need cleaning).
  return Date.parse(input);
}

export function isWithinDays(input: string, days: number): boolean {
  if (days <= 0) return true;
  const t = parseAppleDate(input);
  if (Number.isNaN(t)) return true; // can't parse, don't drop the message
  return t >= Date.now() - days * 24 * 60 * 60 * 1000;
}

export function compareDatesDesc(a: string, b: string): number {
  const ta = parseAppleDate(a);
  const tb = parseAppleDate(b);
  if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
  if (Number.isNaN(ta)) return 1;
  if (Number.isNaN(tb)) return -1;
  return tb - ta;
}
