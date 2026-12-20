import type { Units } from "./types";

export const KG_PER_LB = 0.45359237;

export function toUnit(kg: number, units: Units): number {
  return units === "kg" ? kg : kg / KG_PER_LB;
}

export function toKg(value: number, units: Units): number {
  return units === "kg" ? value : value * KG_PER_LB;
}

/** Round to the nearest plate step, never below one step. */
export function roundTo(value: number, step: number): number {
  if (step <= 0) return value;
  const r = Math.round(value / step) * step;
  return Math.max(step, Number(r.toFixed(4)));
}

/** Round a kg weight in the user's units, return kg for the API (precision 3 dp). */
export function roundKg(kg: number, step: number, units: Units): number {
  const rounded = roundTo(toUnit(kg, units), step);
  return Number(toKg(rounded, units).toFixed(3));
}

export function fmt(kg: number | null | undefined, units: Units): string {
  if (kg == null) return "bodyweight";
  const v = toUnit(kg, units);
  return `${Number(v.toFixed(2))} ${units}`;
}

export const LOWER_BODY = new Set(["quadriceps", "hamstrings", "glutes", "lower_back", "abductors", "adductors"]);

/** Default increment and rounding step for an exercise, in the user's units. */
export function defaultIncrement(equipment: string | undefined, muscle: string | undefined, units: Units): { increment: number; roundStep: number } {
  const lower = muscle ? LOWER_BODY.has(muscle) : false;
  const kg = units === "kg";
  switch (equipment) {
    case "barbell":
      return lower ? { increment: kg ? 5 : 10, roundStep: kg ? 2.5 : 5 } : { increment: kg ? 2.5 : 5, roundStep: kg ? 2.5 : 5 };
    case "dumbbell":
      return { increment: kg ? 2 : 5, roundStep: kg ? 1 : 2.5 };
    case "kettlebell":
      return { increment: kg ? 4 : 9, roundStep: kg ? 2 : 1 };
    case "plate":
      return { increment: kg ? 2.5 : 5, roundStep: kg ? 1.25 : 2.5 };
    default: // machine, cable, other
      return lower ? { increment: kg ? 5 : 10, roundStep: kg ? 2.5 : 5 } : { increment: kg ? 2.5 : 5, roundStep: kg ? 2.5 : 5 };
  }
}
