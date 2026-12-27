import type { ProgressResult, RoutineExercise, RoutineSet, RuleConfig, RuleState, Units, WorkoutExercise, WorkoutSet } from "../types";
import { fmt, roundKg, toKg } from "../units";

export const GZCLP_STAGES: Record<"T1" | "T2", Array<[sets: number, reps: number]>> = {
  T1: [[5, 3], [6, 2], [10, 1]],
  T2: [[3, 10], [3, 8], [3, 6]],
};

const isWorking = (s: { type?: string }) => !s.type || s.type === "normal" || s.type === "failure";

function workingSets<T extends { type?: string }>(sets: T[]): T[] {
  return sets.filter(isWorking);
}

function performedWorking(ex: WorkoutExercise): WorkoutSet[] {
  return workingSets(ex.sets).filter((s) => s.reps != null);
}

function repsList(sets: WorkoutSet[]): string {
  return sets.map((s) => s.reps).join(", ");
}

/** Replace the working sets of a routine exercise, keeping warm-ups and drop sets. */
function rebuildSets(original: RoutineSet[], working: RoutineSet[]): RoutineSet[] {
  const firstWorking = original.findIndex(isWorking);
  if (firstWorking === -1) return working;
  const before = original.slice(0, firstWorking).filter((s) => !isWorking(s));
  const after = original.slice(firstWorking).filter((s) => !isWorking(s));
  return [...before, ...working, ...after];
}

/** Same number of working sets, new weight (and optionally new fixed reps). */
function setWorkingWeight(original: RoutineSet[], kg: number, reps?: number): RoutineSet[] {
  return original.map((s) => {
    if (!isWorking(s)) return { ...s };
    const next: RoutineSet = { ...s, weight_kg: kg };
    if (reps != null && !s.rep_range) next.reps = reps;
    return next;
  });
}

function sameWeights(a: RoutineSet[], b: RoutineSet[]): boolean {
  return JSON.stringify(a.map((s) => [s.type, s.weight_kg, s.reps, s.rep_range])) === JSON.stringify(b.map((s) => [s.type, s.weight_kg, s.reps, s.rep_range]));
}

interface Ctx {
  routine: RoutineExercise;
  done: WorkoutExercise;
  rule: RuleConfig;
  state: RuleState;
  units: Units;
  base: number; // kg the lifter actually used on working sets
  perf: WorkoutSet[];
  plannedCount: number;
}

const inc = (c: Ctx) => toKg(c.rule.increment, c.units);
/**
 * The weight to load for a target. Goes by the equipment: a machine stack the
 * lifter entered wins (next pin up, even an odd one like 52 -> 59), then a
 * weight they have logged before that is close, then plate rounding.
 */
function round(c: Ctx, kg: number): number {
  const std = roundKg(kg, c.rule.roundStep, c.units);
  const eps = 0.01;
  const step = Math.max(inc(c), toKg(c.rule.roundStep, c.units));
  const pick = (list: number[] | undefined, maxGap: number) => {
    if (!list?.length) return undefined;
    if (kg > c.base + eps) {
      const up = [...list].filter((s) => s > c.base + eps).sort((a, b) => a - b)[0];
      return up != null && up - c.base <= maxGap ? up : undefined;
    }
    const down = [...list].filter((s) => s <= kg + eps).sort((a, b) => b - a)[0];
    return down != null && kg - down <= maxGap ? down : undefined;
  };
  // Logged weights only nudge a target to a weight the lifter has really used next to it,
  // never shrinking an intended jump: up for an increase, down for a decrease.
  const seen = (() => {
    const list = c.rule.seenKg;
    if (!list?.length) return undefined;
    if (kg > c.base + eps) return [...list].filter((s) => s >= kg - eps && s <= kg + step * 0.75).sort((a, b) => a - b)[0];
    return [...list].filter((s) => s <= kg + eps && s >= kg - step * 0.75).sort((a, b) => b - a)[0];
  })();
  return pick(c.rule.stackKg, Math.max(c.base * 0.25, step)) ?? seen ?? std;
}
const w = (c: Ctx, kg: number) => fmt(kg, c.units);

function result(c: Ctx, sets: RoutineSet[], reason: string, state: RuleState): ProgressResult {
  return { changed: !sameWeights(c.routine.sets, sets), sets, reason, state };
}

function hold(c: Ctx, reason: string, state: RuleState = c.state): ProgressResult {
  // Keep the weight the lifter actually used, so the routine matches reality.
  return result(c, setWorkingWeight(c.routine.sets, c.base), reason, state);
}

/**
 * An off day: far fewer reps than last time at the same weight (under 70%).
 * Bad sleep or a cold shouldn't start a deload, so it isn't counted as a miss.
 */
function isOffDay(c: Ctx): boolean {
  const total = c.perf.reduce((n, s) => n + (s.reps ?? 0), 0);
  return c.state.lastKg === c.base && (c.state.lastReps ?? 0) > 0 && total < 0.7 * (c.state.lastReps ?? 0);
}

function deloadOrCount(c: Ctx, missMsg: string, defaultLimit: number): ProgressResult {
  if (isOffDay(c)) {
    return { ...hold(c, `${missMsg} Well under last time at this weight (${c.state.lastReps} reps), so this counts as an off day, not a miss. Same target next time.`, c.state), offDay: true } as ProgressResult;
  }
  const fails = (c.state.fails ?? 0) + 1;
  const limit = c.rule.failLimit ?? defaultLimit;
  if (fails >= limit) {
    const pct = c.rule.deloadPct ?? 0.1;
    const kg = round(c, c.base * (1 - pct));
    // Double progression keeps its rep range on a deload; a target left over from an earlier linear rule must not leak in.
    const sets = c.rule.kind === "double" ? withRange(c, setWorkingWeight(c.routine.sets, kg)) : setWorkingWeight(c.routine.sets, kg, c.rule.targetReps);
    return result(c, sets, `${missMsg} Missed ${fails} sessions in a row, so deload ${Math.round(pct * 100)}% to ${w(c, kg)}.`, { ...c.state, fails: 0 });
  }
  return hold(c, `${missMsg} Holding ${w(c, c.base)} (miss ${fails} of ${limit}).`, { ...c.state, fails });
}

/** The rep range double progression works in: the rule's, else the routine's, else 8-12. */
function repRange(c: Ctx): { min: number; max: number } {
  const range = workingSets(c.routine.sets)[0]?.rep_range;
  return { min: c.rule.repMin ?? range?.start ?? 8, max: c.rule.repMax ?? range?.end ?? 12 };
}

/** Write the range itself into Hevy, so a set shows "8-12" rather than a bare number. Ranges already there are kept. */
function withRange(c: Ctx, sets: RoutineSet[]): RoutineSet[] {
  const { min, max } = repRange(c);
  return sets.map((s) => (isWorking(s) && !s.rep_range ? { ...s, reps: min, rep_range: { start: min, end: max } } : s));
}

function doubleProgression(c: Ctx): ProgressResult {
  const { min, max } = repRange(c);
  const allTop = c.perf.length >= c.plannedCount && c.perf.every((s) => (s.reps ?? 0) >= max);
  const anyBelow = c.perf.some((s) => (s.reps ?? 0) < min) || c.perf.length < c.plannedCount;
  const did = `Did ${repsList(c.perf)} at ${w(c, c.base)} (range ${min}-${max}).`;
  if (allTop) {
    const kg = round(c, c.base + inc(c));
    const sets = withRange(c, setWorkingWeight(c.routine.sets, kg));
    return result(c, sets, `${did} Top of the range on every set. Next: ${w(c, kg)}, aim for ${min}-${max} reps.`, { ...c.state, fails: 0 });
  }
  if (anyBelow) return deloadOrCount(c, `${did} Below ${min} reps.`, 2);
  // A concrete aim for each set: one more rep than last time, up to the top of the range.
  const aim = c.perf.map((s) => Math.min(max, (s.reps ?? 0) + 1)).join(", ");
  return hold(c, `${did} Keep ${w(c, c.base)} and aim for ${aim} next time; it goes up once every set reaches ${max}.`, { ...c.state, fails: 0 });
}

function linear(c: Ctx): ProgressResult {
  const target = c.rule.targetReps ?? workingSets(c.routine.sets)[0]?.reps ?? 5;
  const success = c.perf.length >= c.plannedCount && c.perf.every((s) => (s.reps ?? 0) >= target);
  const did = `Did ${repsList(c.perf)} at ${w(c, c.base)} (target ${c.plannedCount}x${target}).`;
  if (success) {
    const kg = round(c, c.base + inc(c));
    return result(c, setWorkingWeight(c.routine.sets, kg, target), `${did} All sets hit. Next: ${w(c, kg)}.`, { ...c.state, fails: 0 });
  }
  return deloadOrCount(c, `${did} Not all sets hit.`, 3);
}

function rpe(c: Ctx): ProgressResult {
  const target = c.rule.targetRpe ?? 8;
  const rpes = c.perf.map((s) => s.rpe).filter((r): r is number => r != null);
  if (rpes.length === 0) {
    const fallback = workingSets(c.routine.sets)[0]?.rep_range ? doubleProgression(c) : linear(c);
    return { ...fallback, reason: `No RPE logged, used ${workingSets(c.routine.sets)[0]?.rep_range ? "double progression" : "linear"}. ${fallback.reason}` };
  }
  const top = Math.max(...rpes);
  const did = `Top RPE ${top} at ${w(c, c.base)} (target RPE ${target}).`;
  if (top <= target - 1) {
    const kg = round(c, c.base + inc(c));
    return result(c, setWorkingWeight(c.routine.sets, kg), `${did} Felt easier than planned. Next: ${w(c, kg)}.`, c.state);
  }
  if (top >= target + 1) {
    const kg = round(c, c.base - inc(c));
    return result(c, setWorkingWeight(c.routine.sets, kg), `${did} Harder than planned. Next: ${w(c, kg)}.`, c.state);
  }
  return hold(c, `${did} On target. Holding ${w(c, c.base)}.`);
}

function topSet(c: Ctx): ProgressResult {
  const planned = workingSets(c.routine.sets);
  const targetTop = c.rule.targetReps ?? planned[0]?.reps ?? 5;
  const pct = c.rule.backoffPct ?? 0.9;
  const top = c.perf[0];
  let nextTop = c.base;
  let msg: string;
  if (top && (top.reps ?? 0) >= targetTop) {
    nextTop = round(c, c.base + inc(c));
    msg = `Top set ${top.reps} reps at ${w(c, c.base)} (target ${targetTop}). Next top set: ${w(c, nextTop)}.`;
  } else {
    msg = `Top set ${top?.reps ?? 0} reps at ${w(c, c.base)}, under the target of ${targetTop}. Holding the top set.`;
  }
  const backoff = round(c, nextTop * pct);
  let i = 0;
  const sets = c.routine.sets.map((s) => {
    if (!isWorking(s)) return { ...s };
    const kg = i++ === 0 ? nextTop : backoff;
    return { ...s, weight_kg: kg };
  });
  return result(c, sets, `${msg} Back-offs at ${Math.round(pct * 100)}%: ${w(c, backoff)}.`, c.state);
}

function inferStage(c: Ctx, tier: "T1" | "T2"): number {
  if (c.state.stage != null) return c.state.stage;
  const planned = workingSets(c.routine.sets);
  const i = GZCLP_STAGES[tier].findIndex(([n, r]) => n === planned.length && planned[0]?.reps === r);
  return i === -1 ? 0 : i;
}

function gzclp(c: Ctx): ProgressResult {
  const tier = c.rule.tier ?? "T1";
  const stages = GZCLP_STAGES[tier];
  const stage = inferStage(c, tier);
  const [n, reps] = stages[stage];
  const success = c.perf.length >= n && c.perf.slice(0, n).every((s) => (s.reps ?? 0) >= reps);
  const template: RoutineSet = { ...(workingSets(c.routine.sets)[0] ?? { type: "normal" }), rep_range: null };
  const build = (count: number, r: number, kg: number) => rebuildSets(c.routine.sets, Array.from({ length: count }, () => ({ ...template, type: "normal", reps: r, weight_kg: kg })));
  const did = `${tier} ${n}x${reps}: did ${repsList(c.perf)} at ${w(c, c.base)}.`;
  if (success) {
    const kg = round(c, c.base + inc(c));
    return result(c, build(n, reps, kg), `${did} Passed. Next: ${n}x${reps} at ${w(c, kg)}.`, { ...c.state, stage });
  }
  if (stage < stages.length - 1) {
    const [n2, r2] = stages[stage + 1];
    return result(c, build(n2, r2, c.base), `${did} Missed, so move to ${n2}x${r2} at the same weight.`, { ...c.state, stage: stage + 1 });
  }
  const kg = round(c, c.base * 0.85);
  const [n0, r0] = stages[0];
  return result(c, build(n0, r0, kg), `${did} Missed the last stage, so reset to ${n0}x${r0} at 85%: ${w(c, kg)}.`, { ...c.state, stage: 0 });
}

/**
 * Work out the next session for one exercise.
 * Pure: no I/O, so every rule is unit-tested.
 */
export function progress(routine: RoutineExercise, done: WorkoutExercise, rule: RuleConfig, state: RuleState, units: Units): ProgressResult {
  const noChange = (reason: string): ProgressResult => ({ changed: false, sets: routine.sets.map((s) => ({ ...s })), reason, state });
  if (rule.kind === "hold") return noChange("Set to hold. No change.");
  const perf = performedWorking(done);
  if (perf.length === 0) return noChange("No working sets logged. No change.");
  const weights = perf.map((s) => s.weight_kg).filter((x): x is number => x != null && x > 0);
  if (weights.length === 0) return noChange("Bodyweight sets. No weight to change.");
  // The weight most sets were done at (ties go to the heavier one).
  const counts = new Map<number, number>();
  for (const x of weights) counts.set(x, (counts.get(x) ?? 0) + 1);
  const base = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const c: Ctx = { routine, done, rule, state, units, base: rule.kind === "topset" ? (perf[0].weight_kg ?? base) : base, perf, plannedCount: Math.max(1, workingSets(routine.sets).length) };
  const r = run(c);
  // Remember this session for off-day detection (an off day itself isn't the new reference).
  if ((r as ProgressResult & { offDay?: boolean }).offDay) return r;
  return { ...r, state: { ...r.state, lastKg: c.base, lastReps: perf.reduce((n, s) => n + (s.reps ?? 0), 0) } };
}

function run(c: Ctx): ProgressResult {
  switch (c.rule.kind) {
    case "double":
      return doubleProgression(c);
    case "linear":
      return linear(c);
    case "rpe":
      return rpe(c);
    case "topset":
      return topSet(c);
    case "gzclp":
      return gzclp(c);
    default:
      return { changed: false, sets: c.routine.sets.map((s) => ({ ...s })), reason: "No change.", state: c.state };
  }
}
