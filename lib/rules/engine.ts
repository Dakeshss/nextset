import type { ProgressResult, RoutineExercise, RoutineSet, RuleConfig, RuleState, Units, WorkoutExercise, WorkoutSet } from "../types";
import type { Reply } from "../replies";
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

const totalReps = (sets: WorkoutSet[]) => sets.reduce((n, s) => n + (s.reps ?? 0), 0);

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

/**
 * The next weight up. Normally one increment. While coming back from time off
 * it goes halfway to the weight from before the break, since the lifter has
 * already handled that weight, and never past it.
 */
function nextUp(c: Ctx): number {
  const plain = round(c, c.base + inc(c));
  const goal = c.state.comebackKg;
  if (!goal || goal <= c.base + 0.01) return plain;
  const want = c.base + (goal - c.base) / 2;
  const half = c.rule.stackKg?.length ? (c.rule.stackKg.filter((s) => s > c.base + 0.01 && s <= want + 0.01).sort((a, b) => b - a)[0] ?? plain) : roundKg(want, c.rule.roundStep, c.units);
  return Math.min(goal, Math.max(plain, half));
}

/** What to add to a note when a jump is part of a comeback. */
function backNote(c: Ctx, kg: number): string {
  const goal = c.state.comebackKg;
  if (!goal || goal <= c.base + 0.01) return "";
  return kg >= goal - 0.01 ? " That's your weight from before the break." : ` On the way back to ${w(c, goal)}.`;
}

/** " +3 reps on last time.": only when it's the same weight and the same number of sets. */
function gained(c: Ctx): string {
  if (c.state.lastKg !== c.base || !c.state.lastReps || c.state.lastSets !== c.perf.length) return "";
  if (c.perf.some((s) => s.weight_kg !== c.base)) return "";
  const more = totalReps(c.perf) - c.state.lastReps;
  return more > 0 ? ` +${more} ${more === 1 ? "rep" : "reps"} on last time.` : "";
}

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
  const total = totalReps(c.perf);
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
  const did = `Did ${repsList(c.perf)} at ${w(c, c.base)} (range ${min}-${max}).${gained(c)}`;
  if (allTop) {
    const kg = nextUp(c);
    const sets = withRange(c, setWorkingWeight(c.routine.sets, kg));
    return result(c, sets, `${did} Top of the range on every set. Next: ${w(c, kg)}, aim for ${min}-${max} reps.${backNote(c, kg)}`, { ...c.state, fails: 0 });
  }
  if (anyBelow) return deloadOrCount(c, `${did} Below ${min} reps.`, 2);
  // A concrete aim for each set: one more rep than last time, up to the top of the range.
  const aim = c.perf.map((s) => Math.min(max, (s.reps ?? 0) + 1)).join(", ");
  return hold(c, `${did} Keep ${w(c, c.base)} and aim for ${aim} next time; it goes up once every set reaches ${max}.`, { ...c.state, fails: 0 });
}

function linear(c: Ctx): ProgressResult {
  const target = c.rule.targetReps ?? workingSets(c.routine.sets)[0]?.reps ?? 5;
  const success = c.perf.length >= c.plannedCount && c.perf.every((s) => (s.reps ?? 0) >= target);
  const did = `Did ${repsList(c.perf)} at ${w(c, c.base)} (target ${c.plannedCount}x${target}).${gained(c)}`;
  if (success) {
    const kg = nextUp(c);
    return result(c, setWorkingWeight(c.routine.sets, kg, target), `${did} All sets hit. Next: ${w(c, kg)}.${backNote(c, kg)}`, { ...c.state, fails: 0 });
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
    const kg = nextUp(c);
    return result(c, setWorkingWeight(c.routine.sets, kg), `${did} Felt easier than planned. Next: ${w(c, kg)}.${backNote(c, kg)}`, c.state);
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
    nextTop = nextUp(c);
    msg = `Top set ${top.reps} reps at ${w(c, c.base)} (target ${targetTop}). Next top set: ${w(c, nextTop)}.${backNote(c, nextTop)}`;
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
    const kg = nextUp(c);
    return result(c, build(n, reps, kg), `${did} Passed. Next: ${n}x${reps} at ${w(c, kg)}.${backNote(c, kg)}`, { ...c.state, stage });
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
export function progress(routine: RoutineExercise, done: WorkoutExercise, rule: RuleConfig, state: RuleState, units: Units, reply: Reply | null = null): ProgressResult {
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
  const r = reply ? answer(c, reply, run(c)) : run(c);
  // Remember this session for off-day detection (an off day itself isn't the new reference).
  if ((r as ProgressResult & { offDay?: boolean }).offDay) return r;
  const next: RuleState = { ...r.state, lastKg: c.base, lastReps: totalReps(perf), lastSets: perf.every((s) => s.weight_kg === c.base) ? perf.length : undefined };
  // A comeback ends once the old weight is reached, or at the first miss (then it's normal steps again).
  if (state.comebackKg) {
    const target = topWeight(r.sets);
    const missed = (next.fails ?? 0) > (state.fails ?? 0) || (next.stage ?? 0) !== (state.stage ?? next.stage ?? 0) || target < c.base - 0.01;
    if (missed || c.base >= state.comebackKg - 0.01 || target >= state.comebackKg - 0.01) next.comebackKg = undefined;
  }
  return { ...r, state: next };
}

/**
 * The lifter typed something on this exercise in Hevy: do what they said, and
 * say so in the note. Replies only ever make things safer, except "too easy",
 * which can't skip past a set that fell short of the range.
 */
function answer(c: Ctx, reply: Reply, normal: ProgressResult): ProgressResult {
  const next = topWeight(normal.sets);
  const did = `Did ${repsList(c.perf)} at ${w(c, c.base)}.`;
  const at = (kg: number) => (c.rule.kind === "double" ? withRange(c, scaled(c, kg)) : scaled(c, kg));
  // Not a fair test of the weight: leave everything as it was, and don't use it as the next comparison.
  const uncounted = (msg: string) => ({ ...result(c, scaled(c, c.base), `${did} ${msg}`, c.state), offDay: true }) as ProgressResult;
  switch (reply) {
    case "hurt":
      return uncounted(`You said it hurt, so this session doesn't count and the weight stays at ${w(c, c.base)}. Go lighter or skip it if it still hurts.`);
    case "offday":
      return next > c.base + 0.01 ? normal : uncounted(`You said it was a rough day, so it isn't counted as a miss. Same ${w(c, c.base)} next time.`);
    case "hold":
      return result(c, scaled(c, c.base), `${did} You said hold, so it stays at ${w(c, c.base)}.`, { ...normal.state, fails: 0 });
    case "deload": {
      const kg = Math.min(next, round(c, c.base * (1 - (c.rule.deloadPct ?? 0.1))));
      return result(c, at(kg), `${did} You asked for a deload. Next: ${w(c, kg)}.`, { ...c.state, fails: 0 });
    }
    case "heavy": {
      if (next < c.base - 0.01) return normal; // already coming down
      const kg = round(c, c.base - inc(c));
      return result(c, at(kg), `${did} You said it was too heavy. Next: ${w(c, kg)}.`, { ...c.state, fails: 0 });
    }
    case "easy": {
      const { min } = repRange(c);
      const short = c.perf.length < c.plannedCount || (c.rule.kind === "double" ? c.perf.some((s) => (s.reps ?? 0) < min) : next <= c.base + 0.01);
      if (short) return { ...normal, reason: `${normal.reason} You said it was easy, but not every set got there yet.` };
      const from = next > c.base + 0.01 ? next : c.base;
      const kg = round({ ...c, base: from }, from + inc(c));
      return result(c, at(kg), `${did} You said it was easy, so it goes up ${from > c.base + 0.01 ? "two steps" : "early"}. Next: ${w(c, kg)}.`, { ...c.state, fails: 0 });
    }
  }
}

/** Every working set moved in proportion, so back-off sets stay lighter than the top set. */
function scaled(c: Ctx, kg: number): RoutineSet[] {
  if (c.rule.kind !== "topset") return setWorkingWeight(c.routine.sets, kg);
  const back = round({ ...c, base: kg }, kg * (c.rule.backoffPct ?? 0.9));
  let i = 0;
  return c.routine.sets.map((s) => (isWorking(s) ? { ...s, weight_kg: i++ === 0 ? kg : back } : { ...s }));
}

const topWeight = (sets: RoutineSet[]) => Math.max(0, ...workingSets(sets).map((s) => s.weight_kg ?? 0));

/**
 * Lighter weights for the first session after time off. `factor` is the part
 * of the current weight to keep (0.9 = 10% lighter). Sets keep their shape
 * (a back-off set stays lighter than the top set), and the weight from before
 * the break is remembered so later sessions can climb back to it faster.
 */
export function ease(routine: RoutineExercise, rule: RuleConfig, state: RuleState, units: Units, factor: number, why: string): ProgressResult {
  const same = (): ProgressResult => ({ changed: false, sets: routine.sets.map((s) => ({ ...s })), reason: why, state });
  const from = topWeight(routine.sets);
  if (rule.kind === "hold" || from <= 0 || factor >= 1) return same();
  const ctx = (base: number): Ctx => ({ routine, done: { exercise_template_id: routine.exercise_template_id, sets: [] }, rule, state, units, base, perf: [], plannedCount: workingSets(routine.sets).length });
  let sets = routine.sets.map((s) => (isWorking(s) && (s.weight_kg ?? 0) > 0 ? { ...s, weight_kg: Math.min(s.weight_kg!, round(ctx(s.weight_kg!), s.weight_kg! * factor)) } : { ...s }));
  if (rule.kind === "double") sets = withRange(ctx(from), sets);
  const to = topWeight(sets);
  if (to >= from - 0.01) return same(); // too light to take a step off
  const goal = Math.max(state.comebackKg ?? 0, from);
  const oneStep = goal - to <= Math.max(toKg(rule.increment, units), toKg(rule.roundStep, units)) + 0.01;
  return {
    changed: true,
    sets,
    reason: `${why} Starting back at ${fmt(to, units)} instead of ${fmt(from, units)}. ${oneStep ? `Hit your target and you're back on ${fmt(goal, units)}.` : `Hit your target and it climbs back towards ${fmt(goal, units)} in bigger steps.`}`,
    state: { ...state, fails: 0, comebackKg: goal },
  };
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
