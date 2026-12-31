import { describe, expect, it } from "vitest";
import { ease, progress } from "../lib/rules/engine";
import { breakLength, breakPct } from "../lib/rules/comeback";
import { guessRule } from "../lib/rules/guess";
import { isStalled, e1rm } from "../lib/rules/stall";
import type { RoutineExercise, RoutineSet, RuleConfig, WorkoutExercise } from "../lib/types";
import { KG_PER_LB, roundKg, fmt, defaultIncrement } from "../lib/units";

const T = "79D0BB3A"; // bench press template id

function routineEx(sets: RoutineExercise["sets"]): RoutineExercise {
  return { exercise_template_id: T, sets, rest_seconds: 120, notes: "Pause at chest", superset_id: null };
}
function done(sets: Array<[kg: number | null, reps: number | null, rpe?: number | null, type?: string]>): WorkoutExercise {
  return { exercise_template_id: T, sets: sets.map(([weight_kg, reps, rpe, type]) => ({ weight_kg, reps, rpe: rpe ?? null, type: type ?? "normal" })) };
}
const range = (kg: number, n: number, start = 8, end = 12) => Array.from({ length: n }, () => ({ type: "normal", weight_kg: kg, reps: null, rep_range: { start, end } }));
const fixed = (kg: number, n: number, reps: number) => Array.from({ length: n }, () => ({ type: "normal", weight_kg: kg, reps }));
const working = (sets: RoutineExercise["sets"]) => sets.filter((s) => s.type === "normal");

const dbl: RuleConfig = { kind: "double", increment: 2.5, roundStep: 2.5 };
const lin: RuleConfig = { kind: "linear", increment: 2.5, roundStep: 2.5 };

describe("double progression", () => {
  it("adds weight when every set hits the top of the range", () => {
    const r = progress(routineEx(range(60, 3)), done([[60, 12], [60, 12], [60, 12]]), dbl, {}, "kg");
    expect(r.changed).toBe(true);
    expect(working(r.sets).every((s) => s.weight_kg === 62.5)).toBe(true);
    expect(working(r.sets)[0].rep_range).toEqual({ start: 8, end: 12 });
    expect(r.reason).toContain("62.5 kg");
  });

  it("holds when some sets are inside the range", () => {
    const r = progress(routineEx(range(60, 3)), done([[60, 12], [60, 11], [60, 10]]), dbl, {}, "kg");
    expect(r.changed).toBe(false);
    expect(r.reason).toContain("Keep 60 kg");
  });

  it("counts a miss below the range, then deloads after two", () => {
    const first = progress(routineEx(range(60, 3)), done([[60, 9], [60, 7], [60, 6]]), dbl, {}, "kg");
    expect(first.changed).toBe(false);
    expect(first.state.fails).toBe(1);
    const second = progress(routineEx(range(60, 3)), done([[60, 8], [60, 7], [60, 6]]), dbl, first.state, "kg");
    expect(working(second.sets)[0].weight_kg).toBe(55); // 54 rounded to 2.5
    expect(second.state.fails).toBe(0);
  });

  it("a set left out isn't a success or a miss", () => {
    const r = progress(routineEx(range(60, 3)), done([[60, 12], [60, 12]]), dbl, { fails: 1 }, "kg");
    expect(r.sets[0].weight_kg).toBe(60);
    expect(r.state.fails).toBe(0);
    expect(r.reason).toContain("That's 2 of 3 sets");
    expect(r.reason).not.toContain("Below");
  });

  it("follows the weight actually lifted when it differs from the plan", () => {
    const r = progress(routineEx(range(60, 3)), done([[65, 10], [65, 10], [65, 9]]), dbl, {}, "kg");
    expect(working(r.sets)[0].weight_kg).toBe(65);
    expect(r.changed).toBe(true);
  });

  it("keeps warm-up sets untouched and in place", () => {
    const sets = [{ type: "warmup", weight_kg: 20, reps: 10 }, ...range(60, 3)];
    const r = progress(routineEx(sets), done([[20, 10, null, "warmup"], [60, 12], [60, 12], [60, 12]]), dbl, {}, "kg");
    expect(r.sets[0]).toEqual({ type: "warmup", weight_kg: 20, reps: 10 });
    expect(r.sets).toHaveLength(4);
  });
});

describe("linear", () => {
  it("adds the increment when all target reps are hit", () => {
    const r = progress(routineEx(fixed(100, 5, 5)), done([[100, 5], [100, 5], [100, 5], [100, 5], [100, 6]]), { ...lin, increment: 5 }, {}, "kg");
    expect(working(r.sets).every((s) => s.weight_kg === 105 && s.reps === 5)).toBe(true);
  });

  it("deloads 10% after three misses", () => {
    let state = {};
    let r;
    for (let i = 0; i < 3; i++) {
      r = progress(routineEx(fixed(100, 5, 5)), done([[100, 5], [100, 5], [100, 4], [100, 3], [100, 3]]), lin, state, "kg");
      state = r.state;
    }
    expect(working(r!.sets)[0].weight_kg).toBe(90);
    expect(r!.reason).toContain("deload 10%");
  });
});

describe("pounds", () => {
  it("rounds to 5 lb plates and stores exact kg", () => {
    const kg135 = 135 * KG_PER_LB;
    const rule: RuleConfig = { kind: "linear", increment: 5, roundStep: 5 };
    const r = progress(routineEx(fixed(kg135, 3, 5)), done([[kg135, 5], [kg135, 5], [kg135, 5]]), rule, {}, "lb");
    expect(working(r.sets)[0].weight_kg).toBeCloseTo(140 * KG_PER_LB, 3);
    expect(r.reason).toContain("140 lb");
  });

  it("formats and rounds both units", () => {
    expect(fmt(61.235, "lb")).toBe("135 lb");
    expect(roundKg(61.2, 2.5, "kg")).toBe(60);
    expect(roundKg(61.4, 2.5, "kg")).toBe(62.5);
    expect(fmt(null, "kg")).toBe("bodyweight");
  });
});

describe("RPE target", () => {
  const rule: RuleConfig = { kind: "rpe", increment: 2.5, roundStep: 2.5, targetRpe: 8 };
  it("adds weight when RPE is at least 1 under target", () => {
    const r = progress(routineEx(fixed(80, 3, 5)), done([[80, 5, 6], [80, 5, 6.5], [80, 5, 7]]), rule, {}, "kg");
    expect(working(r.sets)[0].weight_kg).toBe(82.5);
  });
  it("drops weight when RPE is at least 1 over target", () => {
    const r = progress(routineEx(fixed(80, 3, 5)), done([[80, 5, 9], [80, 5, 9], [80, 5, 9.5]]), rule, {}, "kg");
    expect(working(r.sets)[0].weight_kg).toBe(77.5);
  });
  it("holds on target", () => {
    const r = progress(routineEx(fixed(80, 3, 5)), done([[80, 5, 7.5], [80, 5, 8], [80, 5, 8.5]]), rule, {}, "kg");
    expect(r.changed).toBe(false);
  });
  it("falls back when no RPE is logged, and says so", () => {
    const r = progress(routineEx(range(60, 3)), done([[60, 12], [60, 12], [60, 12]]), rule, {}, "kg");
    expect(working(r.sets)[0].weight_kg).toBe(62.5);
    expect(r.reason).toMatch(/^No RPE logged, used double progression/);
  });
});

describe("top set and back-offs", () => {
  it("raises the top set and sets back-offs at 90%", () => {
    const rule: RuleConfig = { kind: "topset", increment: 5, roundStep: 2.5, backoffPct: 0.9 };
    const sets = [...fixed(140, 1, 3), ...fixed(125, 3, 5)];
    const r = progress(routineEx(sets), done([[140, 3], [125, 5], [125, 5], [125, 5]]), rule, {}, "kg");
    const ws = working(r.sets);
    expect(ws[0].weight_kg).toBe(145);
    expect(ws.slice(1).every((s) => s.weight_kg === 130)).toBe(true); // 130.5 rounded to 130
  });
  it("holds the top set when it misses", () => {
    const rule: RuleConfig = { kind: "topset", increment: 5, roundStep: 2.5, backoffPct: 0.9 };
    const sets = [...fixed(140, 1, 3), ...fixed(125, 3, 5)];
    const r = progress(routineEx(sets), done([[140, 2], [125, 5], [125, 5], [125, 5]]), rule, {}, "kg");
    expect(working(r.sets)[0].weight_kg).toBe(140);
    expect(r.reason).toContain("Holding the top set");
  });
});

describe("GZCLP", () => {
  const rule: RuleConfig = { kind: "gzclp", tier: "T1", increment: 2.5, roundStep: 2.5 };
  it("passes at 5x3 and adds weight", () => {
    const r = progress(routineEx(fixed(100, 5, 3)), done([[100, 3], [100, 3], [100, 3], [100, 3], [100, 6]]), rule, {}, "kg");
    expect(working(r.sets)).toHaveLength(5);
    expect(working(r.sets)[0].weight_kg).toBe(102.5);
    expect(r.state.stage).toBe(0);
  });
  it("moves to 6x2 at the same weight on a miss", () => {
    const r = progress(routineEx(fixed(100, 5, 3)), done([[100, 3], [100, 3], [100, 3], [100, 2], [100, 2]]), rule, {}, "kg");
    expect(working(r.sets)).toHaveLength(6);
    expect(working(r.sets).every((s) => s.reps === 2 && s.weight_kg === 100)).toBe(true);
    expect(r.state.stage).toBe(1);
  });
  it("resets to 5x3 at 85% after failing 10x1", () => {
    const r = progress(routineEx(fixed(100, 10, 1)), done(Array.from({ length: 9 }, () => [100, 1] as [number, number])), rule, {}, "kg");
    expect(working(r.sets)).toHaveLength(5);
    expect(working(r.sets)[0].weight_kg).toBe(85);
    expect(r.state.stage).toBe(0);
  });
  it("runs T2 stages", () => {
    const r = progress(routineEx(fixed(60, 3, 10)), done([[60, 10], [60, 9], [60, 8]]), { ...rule, tier: "T2" }, {}, "kg");
    expect(working(r.sets).every((s) => s.reps === 8)).toBe(true);
  });
});

describe("no-ops", () => {
  it("hold never changes anything", () => {
    const r = progress(routineEx(range(60, 3)), done([[60, 12], [60, 12], [60, 12]]), { ...dbl, kind: "hold" }, {}, "kg");
    expect(r.changed).toBe(false);
  });
  it("skips bodyweight sets", () => {
    const r = progress(routineEx(fixed(0, 3, 10)), done([[null, 10], [null, 10]]), lin, {}, "kg");
    expect(r.changed).toBe(false);
  });
  it("skips when nothing was logged", () => {
    const r = progress(routineEx(fixed(60, 3, 10)), done([]), lin, {}, "kg");
    expect(r.changed).toBe(false);
  });
});

describe("guessRule", () => {
  it("uses double progression for rep ranges", () => {
    const g = guessRule(routineEx(range(60, 3, 6, 10)), { id: T, equipment: "barbell", primary_muscle_group: "chest", type: "weight_reps" }, "kg");
    expect(g).toMatchObject({ kind: "double", repMin: 6, repMax: 10, increment: 2.5 });
  });
  it("uses linear with 5 kg for lower-body barbell lifts", () => {
    const g = guessRule(routineEx(fixed(100, 5, 5)), { id: "squat", equipment: "barbell", primary_muscle_group: "quadriceps", type: "weight_reps" }, "kg");
    expect(g).toMatchObject({ kind: "linear", targetReps: 5, increment: 5 });
  });
  it("holds exercises without load", () => {
    expect(guessRule(routineEx(fixed(0, 3, 10)), { id: "plank", type: "duration" }, "kg").kind).toBe("hold");
  });
  it("has dumbbell and pound defaults", () => {
    expect(defaultIncrement("dumbbell", "chest", "kg").increment).toBe(2);
    expect(defaultIncrement("barbell", "hamstrings", "lb").increment).toBe(10);
  });
});

describe("stall detection", () => {
  const entry = (id: string, day: number, kg: number, reps: number) => ({ workout_id: id, workout_start_time: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`, weight_kg: kg, reps, set_type: "normal" });
  it("flags three sessions without a new best", () => {
    const h = [entry("a", 1, 100, 5), entry("b", 4, 100, 5), entry("c", 8, 100, 4), entry("d", 11, 97.5, 5)];
    expect(isStalled(h).stalled).toBe(true);
  });
  it("does not flag steady progress", () => {
    const h = [entry("a", 1, 100, 5), entry("b", 4, 102.5, 5), entry("c", 8, 105, 5), entry("d", 11, 107.5, 5)];
    expect(isStalled(h).stalled).toBe(false);
  });
  it("needs enough history", () => {
    expect(isStalled([entry("a", 1, 100, 5)]).stalled).toBe(false);
    expect(e1rm(100, 1)).toBe(100);
  });
  it("filling up the later sets isn't being stuck", () => {
    const day = (id: string, d: number, kg: number, reps: number[]) => reps.map((r) => entry(id, d, kg, r));
    expect(isStalled([...day("a", 1, 60, [12, 9, 8]), ...day("b", 2, 60, [12, 10, 8]), ...day("c", 3, 60, [12, 11, 9]), ...day("d", 4, 60, [12, 12, 10])]).stalled).toBe(false);
    expect(isStalled([...day("a", 1, 60, [12, 9, 8]), ...day("b", 2, 60, [12, 9, 8]), ...day("c", 3, 60, [11, 9, 8]), ...day("d", 4, 60, [12, 9, 7])]).stalled).toBe(true);
  });
  it("the first sessions at a new weight aren't being stuck", () => {
    expect(isStalled([entry("a", 1, 60, 12), entry("b", 2, 60, 12), entry("c", 3, 62.5, 8), entry("d", 4, 62.5, 8), entry("e", 5, 62.5, 9)]).stalled).toBe(false);
  });
});

describe("sanitizeRule", () => {
  it("rejects typos and impossible values", async () => {
    const { sanitizeRule } = await import("../lib/rules/guess");
    const prev = { kind: "double" as const, increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 };
    const r = sanitizeRule({ kind: "double", increment: 250, roundStep: -1, repMin: 15, repMax: 6, targetRpe: 14, backoffPct: 9 }, prev, "kg");
    expect(r.increment).toBe(2.5);
    expect(r.roundStep).toBe(2.5);
    expect([r.repMin, r.repMax]).toEqual([6, 15]);
    expect(r.targetRpe).toBe(10);
    expect(r.backoffPct).toBe(1);
    expect(sanitizeRule({ ...prev, increment: 0 }, prev, "kg").increment).toBe(2.5);
    expect(sanitizeRule({ ...prev, increment: 5 }, prev, "kg").increment).toBe(5);
  });
});

describe("convertRuleUnits", () => {
  it("converts increments to plate-friendly numbers and keeps the rest", async () => {
    const { convertRuleUnits } = await import("../lib/rules/guess");
    const r = { kind: "double" as const, increment: 2.5, roundStep: 2.5, repMin: 6, repMax: 10 };
    expect(convertRuleUnits(r, "kg", "lb")).toEqual({ ...r, increment: 5, roundStep: 5 });
    expect(convertRuleUnits({ ...r, increment: 5, roundStep: 5 }, "lb", "kg")).toEqual({ ...r, increment: 2.5, roundStep: 2.5 });
    expect(convertRuleUnits(r, "kg", "kg")).toBe(r);
  });
});

describe("scaleWarmups", () => {
  it("keeps the warm-up ladder's shape as the working weight moves, rounded to plates", async () => {
    const { scaleWarmups } = await import("../lib/warmups");
    const w = (kg: number) => ({ type: "warmup", weight_kg: kg, reps: 8 });
    const n = (kg: number) => ({ type: "normal", weight_kg: kg, reps: 8 });
    const before = [w(20), w(40), n(60), n(60)];
    const up = scaleWarmups(before, [w(20), w(40), n(65), n(65)], 2.5, "kg");
    expect(up.map((s) => s.weight_kg)).toEqual([22.5, 42.5, 65, 65]);
    const down = scaleWarmups(before, [w(20), w(40), n(55), n(55)], 2.5, "kg");
    expect(down.map((s) => s.weight_kg)).toEqual([17.5, 37.5, 55, 55]);
    expect(scaleWarmups(before, before, 2.5, "kg")).toEqual(before);
    expect(scaleWarmups([w(0), n(60)], [w(0), n(62.5)], 2.5, "kg")[0].weight_kg).toBe(0); // bodyweight warm-up untouched
  });
});

describe("off days", () => {
  it("a session far below the last one at the same weight isn't counted as a miss", () => {
    const rule = { kind: "double" as const, increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 };
    const ex = { exercise_template_id: "X", sets: Array.from({ length: 3 }, () => ({ type: "normal", weight_kg: 60, reps: null, rep_range: { start: 8, end: 12 } })) };
    const done = (reps: number[]) => ({ exercise_template_id: "X", sets: reps.map((r) => ({ type: "normal", weight_kg: 60, reps: r })) });
    const s1 = progress(ex, done([10, 9, 9]), rule, {}, "kg");
    expect(s1.state).toMatchObject({ lastKg: 60, lastReps: 28 });
    const bad = progress(ex, done([7, 6, 5]), rule, s1.state, "kg"); // 18 < 70% of 28
    expect(bad.reason).toMatch(/off day/);
    expect(bad.state.fails ?? 0).toBe(0);
    expect(bad.state.lastReps).toBe(28); // the off day isn't the new reference
    const meh = progress(ex, done([8, 7, 7]), rule, s1.state, "kg"); // 22 >= 70%: a real miss
    expect(meh.state.fails).toBe(1);
  });
});

describe("equipment-aware weights", () => {
  const rule = { kind: "double" as const, increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 };
  const ex = (kg: number) => ({ exercise_template_id: "X", sets: Array.from({ length: 2 }, () => ({ type: "normal", weight_kg: kg, reps: null, rep_range: { start: 8, end: 12 } })) });
  const top = (kg: number) => ({ exercise_template_id: "X", sets: [12, 12].map((r) => ({ type: "normal", weight_kg: kg, reps: r })) });
  const low = (kg: number) => ({ exercise_template_id: "X", sets: [5, 5].map((r) => ({ type: "normal", weight_kg: kg, reps: r })) });
  it("a machine stack moves to the next real pin, even an odd one", () => {
    expect(progress(ex(52), top(52), { ...rule, stackKg: [45, 52, 59, 66] }, {}, "kg").sets[0].weight_kg).toBe(59);
  });
  it("a deload lands on a real pin below", () => {
    const r = progress(ex(59), low(59), { ...rule, stackKg: [45, 52, 59, 66] }, { fails: 1 }, "kg");
    expect(r.sets[0].weight_kg).toBe(52);
  });
  it("a learned weight right above the target is used, a far one isn't", () => {
    expect(progress(ex(22), top(22), { ...rule, increment: 2, roundStep: 2, seenKg: [20, 22, 24.5] }, {}, "kg").sets[0].weight_kg).toBe(24.5);
    expect(progress(ex(52), top(52), { ...rule, seenKg: [52, 59] }, {}, "kg").sets[0].weight_kg).toBe(55);
  });
  it("never shrinks an intended jump", () => {
    expect(progress(ex(60), top(60), { ...rule, increment: 5, seenKg: [60, 62.5] }, {}, "kg").sets[0].weight_kg).toBe(65);
  });
});

describe("double progression deload", () => {
  it("writes the rep range, never a target left over from a linear rule", () => {
    const rule = { kind: "double" as const, increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12, targetReps: 5 };
    const ex = { exercise_template_id: "X", sets: [11, 7].map((reps) => ({ type: "normal", weight_kg: 53, reps })) };
    const done = { exercise_template_id: "X", sets: [7, 7].map((reps) => ({ type: "normal", weight_kg: 53, reps })) };
    const r = progress(ex, done, rule, { fails: 1 }, "kg");
    expect(r.reason).toMatch(/deload/);
    for (const s of r.sets) {
      expect(s.weight_kg).toBe(47.5);
      expect(s.rep_range).toEqual({ start: 8, end: 12 });
      expect(s.reps).toBe(8);
    }
  });
});

describe("reps gained since last time", () => {
  const rule = { kind: "double" as const, increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 };
  const ex = { exercise_template_id: "X", sets: [1, 2, 3].map(() => ({ type: "normal", weight_kg: 60, reps: null, rep_range: { start: 8, end: 12 } })) };
  const did = (reps: number[], kg = 60) => ({ exercise_template_id: "X", sets: reps.map((r) => ({ type: "normal", weight_kg: kg, reps: r })) });
  const after = (first: ReturnType<typeof did>, second: ReturnType<typeof did>) => progress(ex, second, rule, progress(ex, first, rule, {}, "kg").state, "kg").reason;

  it("says how many more reps, on holds and misses", () => {
    expect(after(did([10, 9, 9]), did([10, 10, 11]))).toMatch(/^Did 10, 10, 11 at 60 kg \(range 8-12\)\. \+3 reps on last time\. Keep 60 kg/);
    expect(after(did([10, 9, 9]), did([10, 10, 9]))).toMatch(/\+1 rep on last time/);
    expect(after(did([9, 7, 6]), did([9, 8, 7]))).toMatch(/\+2 reps on last time\. Below 8 reps/);
  });
  it("stays quiet when it isn't a fair comparison", () => {
    expect(progress(ex, did([10, 10, 10]), rule, {}, "kg").reason).not.toMatch(/last time\./);
    expect(after(did([10, 9, 9]), did([10, 9, 9]))).not.toMatch(/on last time/); // same
    expect(after(did([10, 10, 10]), did([10, 9, 9]))).not.toMatch(/on last time/); // fewer
    expect(after(did([10, 9]), did([10, 9, 9]))).not.toMatch(/on last time/); // an extra set, not better reps
    expect(after(did([10, 9, 9], 57.5), did([10, 10, 10], 60))).not.toMatch(/on last time/); // other weight
  });
});

describe("ease: weights after time off", () => {
  const linear = { kind: "linear" as const, increment: 5, roundStep: 2.5, targetReps: 5 };
  const at = (kg: number, n = 3) => ({ exercise_template_id: "X", sets: Array.from({ length: n }, () => ({ type: "normal", weight_kg: kg, reps: 5 })) });

  it("never raises a weight, and skips ones too light to lower", () => {
    for (let kg = 1; kg <= 200; kg += 0.5) {
      for (const f of [0.95, 0.9, 0.8, 0.7]) {
        const r = ease(at(kg), linear, {}, "kg", f, "");
        for (const s of r.sets) expect(s.weight_kg!).toBeLessThanOrEqual(kg);
        expect(r.changed).toBe(r.sets[0].weight_kg! < kg);
      }
    }
  });
  it("uses the machine's pins, and keeps back-offs under the top set", () => {
    expect(ease(at(59), { ...linear, stackKg: [45, 52, 59, 66] }, {}, "kg", 0.9, "").sets[0].weight_kg).toBe(52);
    const top = { exercise_template_id: "X", sets: [{ type: "normal", weight_kg: 100, reps: 5 }, { type: "normal", weight_kg: 90, reps: 5 }] };
    expect(ease(top, { kind: "topset", increment: 2.5, roundStep: 2.5 }, {}, "kg", 0.9, "").sets.map((s) => s.weight_kg)).toEqual([90, 80]);
  });
  it("leaves holds and bodyweight alone", () => {
    expect(ease(at(50), { ...linear, kind: "hold" }, {}, "kg", 0.8, "").changed).toBe(false);
    expect(ease({ exercise_template_id: "X", sets: [{ type: "normal", weight_kg: null, reps: 10 }] }, linear, {}, "kg", 0.8, "").changed).toBe(false);
  });
  it("a miss on the way back ends the bigger steps", () => {
    const eased = ease(at(100), linear, {}, "kg", 0.8, "");
    const miss = progress({ exercise_template_id: "X", sets: eased.sets }, { exercise_template_id: "X", sets: [5, 5, 3].map((reps) => ({ type: "normal", weight_kg: 80, reps })) }, linear, eased.state, "kg");
    expect(miss.state.comebackKg).toBeUndefined();
    const next = progress({ exercise_template_id: "X", sets: eased.sets }, at(80), linear, miss.state, "kg");
    expect(next.sets[0].weight_kg).toBe(85);
  });
  it("only promises bigger steps when there's more than one to take", () => {
    expect(ease(at(40), { ...linear, increment: 2.5 }, {}, "kg", 0.95, "").reason).toMatch(/back on 40 kg\./);
    expect(ease(at(100), linear, {}, "kg", 0.8, "").reason).toMatch(/climbs back towards 100 kg in bigger steps/);
  });
  it("works in pounds", () => {
    const lb = (n: number) => n * 0.45359237;
    const r = ease(at(lb(225)), { kind: "linear", increment: 5, roundStep: 5, targetReps: 5 }, {}, "lb", 0.9, "4 weeks since your last workout.");
    expect(r.reason).toMatch(/Starting back at 205 lb instead of 225 lb|Starting back at 200 lb instead of 225 lb/);
  });
});

describe("break lengths", () => {
  it("steps up with time away", () => {
    expect([0, 13, 14, 27, 28, 55, 56, 111, 112, 400].map(breakPct)).toEqual([null, null, 0.05, 0.05, 0.1, 0.1, 0.2, 0.2, 0.3, 0.3]);
    expect(breakLength(16)).toBe("16 days");
    expect(breakLength(30)).toBe("4 weeks");
  });
});

describe("sets at different weights (a real Upper workout, 31 Dec)", () => {
  const six: RuleConfig = { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 6, repMax: 8 };
  const plan = (kgs: number[]): RoutineExercise => ({ exercise_template_id: "X", sets: kgs.map((weight_kg) => ({ type: "normal", weight_kg, reps: 6, rep_range: { start: 6, end: 8 } })) });
  const did = (...sets: Array<[number, number]>): WorkoutExercise => ({ exercise_template_id: "X", sets: sets.map(([weight_kg, reps]) => ({ type: "normal", weight_kg, reps })) });
  const kgs = (r: { sets: RoutineSet[] }) => r.sets.map((s) => s.weight_kg);

  it("Preacher Curl: a lighter second set stays lighter, and the note says what was lifted", () => {
    const r = progress(plan([60, 53]), did([60, 5], [53, 5]), six, {}, "kg");
    expect(kgs(r)).toEqual([60, 53]);
    expect(r.changed).toBe(false);
    expect(r.reason).toBe("Did 5 at 60 kg and 5 at 53 kg (range 6-8). Below 6 reps. Holding 60 kg (miss 1 of 2).");
  });
  it("Lat Pulldown: 80, 80, 72.5 isn't turned into three sets of 80", () => {
    const r = progress(plan([80, 80, 72.5]), did([80, 8], [80, 6], [72.5, 6]), six, {}, "kg");
    expect(kgs(r)).toEqual([80, 80, 72.5]);
    expect(r.reason).toContain("Did 8, 6 at 80 kg and 6 at 72.5 kg (range 6-8). Keep 80 kg and aim for 8, 7, 7");
  });
  it("Chest Press: 9, 9 of three planned sets isn't below 6", () => {
    const r = progress(plan([50, 50, 50]), did([50, 9], [50, 9]), six, {}, "kg");
    expect(kgs(r)).toEqual([50, 50, 50]);
    expect(r.state.fails).toBe(0);
    expect(r.reason).toBe("Did 9, 9 at 50 kg (range 6-8). That's 2 of 3 sets, so it stays at 50 kg and isn't a miss. Do all 3 to go up, or delete the extra set from the routine.");
  });
  it("going up moves every set, and keeps the gap", () => {
    expect(kgs(progress(plan([80, 80, 72.5]), did([80, 8], [80, 8], [72.5, 8]), six, {}, "kg"))).toEqual([82.5, 82.5, 75]);
    // A heavier first set isn't pulled down to the others.
    expect(kgs(progress(plan([100, 80, 80]), did([100, 8], [80, 8], [80, 8]), six, {}, "kg"))).toEqual([102.5, 82.5, 82.5]);
  });
  it("a deload brings every set down, and never puts one up", () => {
    const r = progress(plan([60, 53]), did([60, 5], [53, 5]), six, { fails: 1 }, "kg");
    expect(r.sets[0].weight_kg).toBe(55);
    expect(r.sets[1].weight_kg!).toBeLessThan(53);
  });
  it("only uses pins the machine has", () => {
    const r = progress(plan([60, 53]), did([60, 8], [53, 8]), { ...six, stackKg: [39, 46, 53, 60, 67, 74] }, {}, "kg");
    expect(r.sets[0].weight_kg).toBe(67);
    expect([53, 60]).toContain(r.sets[1].weight_kg);
  });
  it("one tired set on an even plan doesn't change the plan", () => {
    expect(kgs(progress(plan([60, 60, 60]), did([60, 8], [60, 7], [55, 6]), six, {}, "kg"))).toEqual([60, 60, 60]);
  });
  it("follows the weight they moved to, on a mixed plan too", () => {
    expect(kgs(progress(plan([60, 53]), did([62.5, 7], [55, 7]), six, {}, "kg"))).toEqual([62.5, 55]);
  });
  it("linear: stopping early with every set hit isn't a miss either", () => {
    const five: RuleConfig = { kind: "linear", increment: 2.5, roundStep: 2.5, targetReps: 5 };
    const r = progress({ exercise_template_id: "X", sets: [1, 2, 3].map(() => ({ type: "normal", weight_kg: 100, reps: 5 })) }, did([100, 5], [100, 5]), five, { fails: 2 }, "kg");
    expect(kgs(r)).toEqual([100, 100, 100]);
    expect(r.state.fails).toBe(0);
  });
});
