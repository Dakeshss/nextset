import type { RoutineSet, Units } from "./types";
import { roundKg } from "./units";

const working = (s: RoutineSet) => !s.type || s.type === "normal" || s.type === "failure";
const top = (sets: RoutineSet[]) => Math.max(0, ...sets.filter(working).map((s) => s.weight_kg ?? 0));

/**
 * Keep warm-ups in step with the working weight: when the work goes from 60
 * to 62.5 kg, a 40 kg warm-up becomes 42.5 kg. Scales by the same ratio, so
 * the lifter's own warm-up ladder keeps its shape, rounded to their plates.
 * Never lifts a warm-up above the first working weight; leaves bodyweight alone.
 */
export function scaleWarmups(before: RoutineSet[], after: RoutineSet[], roundStep: number, units: Units): RoutineSet[] {
  const a = top(before);
  const b = top(after);
  if (a <= 0 || b <= 0 || a === b) return after;
  const ratio = b / a;
  return after.map((s, i) => {
    if (s.type !== "warmup" || !s.weight_kg || s.weight_kg <= 0) return s;
    const was = before[i]?.type === "warmup" ? (before[i].weight_kg ?? s.weight_kg) : s.weight_kg;
    const kg = Math.min(b, roundKg(was * ratio, roundStep, units));
    return { ...s, weight_kg: kg };
  });
}
