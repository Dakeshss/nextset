import type { ExerciseTemplate, RepGoal, RoutineExercise, RuleConfig, Units } from "../types";
import { defaultIncrement } from "../units";

const isWorking = (s: { type?: string }) => !s.type || s.type === "normal" || s.type === "failure";

/** Exercise types whose load NextSet can change. */
export function isProgressable(t?: ExerciseTemplate): boolean {
  return !t?.type || t.type === "weight_reps";
}

/** Pick a sensible rule from how the routine is already set up, and the rep range the lifter prefers if they chose one. */
export function guessRule(ex: RoutineExercise, template: ExerciseTemplate | undefined, units: Units, prefer?: RepGoal): RuleConfig {
  const { increment, roundStep } = defaultIncrement(template?.equipment, template?.primary_muscle_group, units);
  if (!isProgressable(template)) return { kind: "hold", increment, roundStep };
  const working = ex.sets.filter(isWorking);
  const first = working[0];
  if (first?.rep_range?.start != null && first.rep_range.end != null) {
    return { kind: "double", increment, roundStep, repMin: first.rep_range.start, repMax: first.rep_range.end };
  }
  // No reps set in the routine: a rep range is the safest default (a made-up fixed target isn't).
  if (first?.reps == null) return { kind: "double", increment, roundStep, repMin: prefer?.min ?? STANDARD_RANGE.repMin, repMax: prefer?.max ?? STANDARD_RANGE.repMax };
  return { kind: "linear", increment, roundStep, targetReps: first.reps };
}

export const RULE_LABELS: Record<RuleConfig["kind"], string> = {
  double: "Double progression",
  linear: "Linear",
  rpe: "RPE target",
  topset: "Top set + back-offs",
  gzclp: "GZCLP",
  hold: "Hold (no changes)",
};

/** NextSet's standard double-progression range is 8-12; an exercise's own range is kept. */
export const STANDARD_RANGE = { repMin: 8, repMax: 12 } as const;

/** The ranges offered at setup. "Own" is typed in. */
export const RANGE_CHOICES: RepGoal[] = [{ min: 4, max: 6 }, { min: 6, max: 8 }, { min: 8, max: 12 }, { min: 12, max: 15 }];

export const rangeText = (r: RepGoal) => (r.min === r.max ? String(r.min) : `${r.min}-${r.max}`);

/** Read the rep range picker: a listed range, their own two numbers, or nothing (go by each routine). */
export function readRange(choice: unknown, low: unknown, high: unknown): RepGoal | undefined {
  const pair = choice === "own" ? [low, high] : /^\d+-\d+$/.test(String(choice)) ? String(choice).split("-") : null;
  if (!pair) return undefined;
  const [a, b] = pair.map((v) => (v == null || v === "" ? NaN : Math.round(Number(v))));
  if (!(a >= 1 && a <= 30 && b >= 1 && b <= 30)) return undefined;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

const clamp = (v: number | undefined, lo: number, hi: number, round = false) => {
  if (v == null || !Number.isFinite(v)) return undefined;
  const x = Math.min(hi, Math.max(lo, v));
  return round ? Math.round(x) : x;
};

/**
 * Keep a rule saved from the form inside sane limits, so a typo can't make
 * NextSet write nonsense to someone's routine. Falls back to the previous rule.
 */
export function sanitizeRule(rule: RuleConfig, prev: RuleConfig, units: Units): RuleConfig {
  const maxInc = units === "lb" ? 50 : 25;
  const inc = rule.increment > 0 && rule.increment <= maxInc ? rule.increment : prev.increment;
  const step = rule.roundStep > 0 && rule.roundStep <= maxInc ? rule.roundStep : prev.roundStep;
  let repMin = clamp(rule.repMin, 1, 100, true);
  let repMax = clamp(rule.repMax, 1, 100, true);
  if (repMin != null && repMax != null && repMin > repMax) [repMin, repMax] = [repMax, repMin];
  return {
    ...rule,
    increment: inc,
    roundStep: step,
    repMin,
    repMax,
    targetReps: clamp(rule.targetReps, 1, 100, true),
    targetRpe: clamp(rule.targetRpe, 5, 10),
    backoffPct: clamp(rule.backoffPct, 0.3, 1),
  };
}

/** Move a rule's increment and rounding to the other unit, as a plate-friendly number (2.5 kg -> 5 lb). */
export function convertRuleUnits(rule: RuleConfig, from: Units, to: Units): RuleConfig {
  if (from === to) return rule;
  const conv = (v: number) => {
    const x = to === "lb" ? v * 2.20462 : v / 2.20462;
    const step = to === "lb" ? 2.5 : 1.25;
    return Math.max(step, Math.round(x / step) * step);
  };
  return { ...rule, increment: conv(rule.increment), roundStep: conv(rule.roundStep) };
}
