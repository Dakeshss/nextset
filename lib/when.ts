/** Dates as the lifter sees them. The server runs on UTC, so every date needs their time zone. */
export function validTz(tz: string | undefined | null): string {
  if (!tz || tz.length > 60) return "UTC";
  try {
    new Intl.DateTimeFormat("en-AU", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** "27 Dec". */
export const shortDay = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: tz });

/** "Sun, 27 Dec, 11:41 pm". */
export const fullTime = (iso: string, tz: string) => new Date(iso).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: tz });

/** Days since 1970 on the lifter's own calendar. */
function calendarDay(ms: number, tz: string): number {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms).split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 864e5;
}

/** "today", "yesterday", "5 days ago", by the calendar: 11 pm last night is yesterday, not today. */
export function ago(iso: string, now: number, tz: string): string {
  const d = calendarDay(now, tz) - calendarDay(Date.parse(iso), tz);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 14) return `${d} days ago`;
  return `${Math.floor(d / 7)} weeks ago`;
}
