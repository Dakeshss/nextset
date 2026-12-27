import type { ExerciseTemplate, RoutineExercise, RuleConfig, Units } from "../types";
import { defaultIncrement } from "../units";

const isWorking = (s: { type?: string }) => !s.type || s.type === "normal" || s.type === "failure";

/** Exercise types whose load NextSet can change. */
export function isProgressable(t?: ExerciseTemplate): boolean {
  return !t?.type || t.type === "weight_reps";
}

/** Pick a sensible rule from how the routine is already set up. */
export function guessRule(ex: RoutineExercise, template: ExerciseTemplate | undefined, units: Units): RuleConfig {
  const { increment, roundStep } = defaultIncrement(template?.equipment, template?.primary_muscle_group, units);
  if (!isProgressable(template)) return { kind: "hold", increment, roundStep };
  const working = ex.sets.filter(isWorking);
  const first = working[0];
  if (first?.rep_range?.start != null && first.rep_range.end != null) {
    return { kind: "double", increment, roundStep, repMin: first.rep_range.start, repMax: first.rep_range.end };
  }
  return { kind: "linear", increment, roundStep, targetReps: first?.reps ?? 5 };
}

export const RULE_LABELS: Record<RuleConfig["kind"], string> = {
  double: "Double progression",
  linear: "Linear",
  rpe: "RPE target",
  topset: "Top set + back-offs",
  gzclp: "GZCLP",
  hold: "Hold (no changes)",
};

/** Default double-progression range from a fixed rep target: 8 reps becomes 6-10. */
export function doubleRangeFor(rule: RuleConfig): { repMin: number; repMax: number } {
  if (rule.repMin != null && rule.repMax != null) return { repMin: rule.repMin, repMax: rule.repMax };
  const t = rule.targetReps ?? 8;
  const repMin = Math.max(3, t - 2);
  return { repMin, repMax: repMin + 4 };
}

