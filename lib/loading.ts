import type { Units } from "./types";
import { toUnit } from "./units";

/** Plates found in most gyms, heaviest first, in the lifter's units. */
export const PLATES: Record<Units, number[]> = { kg: [25, 20, 15, 10, 5, 2.5, 1.25], lb: [45, 35, 25, 10, 5, 2.5] };
export const BAR: Record<Units, number> = { kg: 20, lb: 45 };

// Bars that don't weigh what a standard one does: better to say nothing than to be wrong.
const ODD_BAR = /\b(ez|e-z|trap|hex|smith|landmine|t-?bar|safety|axle|curl bar)\b/i;

export const usesStandardBar = (equipment: string | undefined, title: string) => equipment === "barbell" && !ODD_BAR.test(title);

/** Plates for each side of the bar, heaviest first. Null if this weight can't be made from standard plates. */
export function perSide(kg: number, units: Units, bar = BAR[units]): number[] | null {
  let left = Math.round(((toUnit(kg, units) - bar) / 2) * 1000) / 1000;
  if (left < -0.001) return null;
  const out: number[] = [];
  for (const p of PLATES[units]) {
    while (left >= p - 0.001) {
      out.push(p);
      left = Math.round((left - p) * 1000) / 1000;
    }
  }
  return Math.abs(left) < 0.01 ? out : null;
}

/** "25 + 5 + 1.25 a side", "empty bar", or null when it can't be worked out. */
export function loadText(kg: number, units: Units, bar?: number): string | null {
  const p = perSide(kg, units, bar);
  if (!p) return null;
  return p.length ? `${p.join(" + ")} a side` : "just the bar";
}
