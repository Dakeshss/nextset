/**
 * How much lighter to start after time off.
 *
 * Reviews of training breaks find that strength holds up well for about three
 * to four weeks and then drops faster the longer the break lasts, so the first
 * step is small and later ones are bigger:
 * - Mujika & Padilla 2001, https://pubmed.ncbi.nlm.nih.gov/11474330/
 * - McMaster et al. 2013, https://pubmed.ncbi.nlm.nih.gov/23529287/
 * The exact percentages are NextSet's own conservative choice, not from a study.
 */
export const BREAK_TIERS = [
  { days: 14, pct: 0.05 },
  { days: 28, pct: 0.1 },
  { days: 56, pct: 0.2 },
  { days: 112, pct: 0.3 },
] as const;

const DAY = 864e5;

export const daysBetween = (fromMs: number, toMs: number) => Math.floor((toMs - fromMs) / DAY);

/** How much to take off after this many days away, or null if it's not long enough to matter. */
export function breakPct(days: number): number | null {
  return [...BREAK_TIERS].reverse().find((t) => days >= t.days)?.pct ?? null;
}

/** "16 days", "5 weeks": how a lifter would say it. */
export function breakLength(days: number): string {
  return days < 21 ? `${days} days` : `${Math.floor(days / 7)} weeks`;
}
