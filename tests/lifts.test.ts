import { beforeEach, describe, expect, it } from "vitest";
import type { HevyClient } from "../lib/hevy";
import { compact, logWorkouts, merge } from "../lib/liftlog";
import { habit, myLifts, WORKOUTS_KEPT, type LiftsRecord } from "../lib/lifts";
import { buildRoutineRules, syncUser } from "../lib/process";
import { deleteUserData, getKV, getLifts, getRules, getUser, keys, listChanges, MemoryKV, saveUser, setKV, updateLifts, updateRules, type UserRecord } from "../lib/store";
import type { ExerciseTemplate, Routine, Workout } from "../lib/types";

const NOW = Date.parse("2026-12-31T10:00:00Z");
const day = (n: number) => new Date(NOW - n * 864e5).toISOString();
type Ex = [string, string, Array<[number | null, number]>, string?];
const wk = (id: string, ago: number, exs: Ex[], routine_id?: string): Workout => ({
  id,
  routine_id,
  start_time: day(ago),
  end_time: day(ago),
  exercises: exs.map(([t, title, sets, note]) => ({ exercise_template_id: t, title, sets: sets.map(([weight_kg, reps]) => ({ type: "normal", weight_kg, reps })), pinned_notes: note ? [{ content: note }] : [] })),
});
const rec = (ws: Workout[], over: Partial<LiftsRecord> = {}): LiftsRecord => {
  const r: LiftsRecord = { v: 1, workouts: [], info: { B: { type: "weight_reps", equipment: "barbell", muscle: "chest" }, M: { type: "weight_reps", equipment: "machine", muscle: "shoulders" } }, goals: {}, since: NOW - 60 * 864e5, ...over };
  merge(r, [...ws].reverse().map((workout) => ({ type: "updated", workout })));
  return r;
};
const kg = { units: "kg" as const };
const none = { routines: {} };
const bench = (id: string, ago: number, w: number, reps: number[]) => wk(id, ago, [["B", "Bench Press (Barbell)", reps.map((r) => [w, r] as [number, number])]]);

describe("My lifts: next targets from any workout", () => {
  it("goes up once every set reaches the top, and says which plates", () => {
    const [l] = myLifts(rec([bench("1", 5, 60, [10, 9, 9]), bench("2", 2, 60, [12, 12, 12])]), none, [], kg, NOW);
    expect(l).toMatchObject({ title: "Bench Press (Barbell)", to: 62.5, delta: 2.5, sets: "3 sets of 8-12", load: "20 + 1.25 a side", goal: { min: 8, max: 12, from: "habit" } });
    expect(l.past.map((p) => p.text)).toEqual(["12, 12, 12 at 60 kg", "10, 9, 9 at 60 kg"]);
  });
  it("holds short of the top and says what to aim for", () => {
    const [l] = myLifts(rec([bench("1", 5, 60, [10, 9, 9]), bench("2", 2, 60, [11, 10, 9])]), none, [], kg, NOW);
    expect(l).toMatchObject({ to: 60, delta: 0 });
    expect(l.why).toContain("+2 reps on last time");
  });
  it("two misses in a row bring the weight down, but only once they were aiming for a target", () => {
    const ws = [bench("0", 9, 65, [10, 10, 10]), bench("1", 5, 70, [7, 7, 6]), bench("2", 2, 70, [7, 7, 7])];
    const goals = () => ({ B: { min: 8, max: 12 } });
    expect(myLifts(rec(ws, { goals: goals() }), none, [], kg, NOW)[0].to).toBe(62.5);
    // Connected today: past sessions weren't misses.
    const fresh = myLifts(rec(ws, { goals: goals(), since: NOW }), none, [], kg, NOW)[0];
    expect(fresh.to).toBe(70);
    expect(fresh.why).toContain("miss 1 of 2");
  });
  it("ramp-up and back-off sets don't count against the main sets", () => {
    const ramp = wk("1", 1, [["B", "Bench Press (Barbell)", [[40, 12], [50, 10], [60, 12], [60, 12], [50, 6]]]]);
    expect(myLifts(rec([ramp]), none, [], kg, NOW)[0]).toMatchObject({ to: 62.5, sets: "2 sets of 8-12" });
  });
  it("works in the range they already train in, their usual range, or one for this lift", () => {
    const fives = rec([bench("1", 3, 100, [5, 5, 5])]);
    expect(myLifts(fives, none, [], kg, NOW)[0]).toMatchObject({ to: 100, goal: { min: 4, max: 6, from: "habit" } });
    expect(myLifts(fives, none, [], { ...kg, repRange: { min: 6, max: 8 } }, NOW)[0].goal).toEqual({ min: 6, max: 8, from: "default" });
    fives.goals.B = { min: 3, max: 5, own: true };
    expect(myLifts(fives, none, [], { ...kg, repRange: { min: 6, max: 8 } }, NOW)[0]).toMatchObject({ to: 102.5, goal: { min: 3, max: 5, from: "own" } });
  });
  it("reads habits from the middle of what they do", () => {
    const of = (...reps: number[]) => habit([reps.map((r) => ({ kg: 50, reps: r }))]);
    expect([of(3, 3, 3), of(7, 6, 6), of(8, 8, 8), of(12, 11, 10), of(15, 14, 13), of(20, 18, 20)]).toEqual([{ min: 4, max: 6 }, { min: 6, max: 8 }, { min: 8, max: 12 }, { min: 8, max: 12 }, { min: 12, max: 15 }, { min: 15, max: 20 }]);
  });
  it("bodyweight, assisted and timed lifts never get a weight", () => {
    const r = rec([wk("1", 1, [["P", "Pull Up", [[null, 8], [null, 6]]], ["A", "Pull Up (Assisted)", [[20, 12], [20, 12]]], ["T", "Plank", []]])], { info: { P: { type: "bodyweight_reps", equipment: "none" }, A: { type: "bodyweight_assisted_reps", equipment: "machine" } } });
    const ls = myLifts(r, none, [], kg, NOW);
    expect(ls.map((l) => [l.title, l.to, l.why])).toEqual([["Pull Up", null, "Try to beat 8, 6."], ["Pull Up (Assisted)", null, "Try to beat 12, 12."]]);
  });
  it("the same machine twice is left and right, kept even", () => {
    const pair = (id: string, ago: number, l: number[], r: number[]) => wk(id, ago, [["M", "Lateral Raise (Machine)", l.map((x) => [20, x] as [number, number])], ["M", "Lateral Raise (Machine)", r.map((x) => [20, x] as [number, number])]]);
    const ls = myLifts(rec([pair("1", 4, [10, 10], [9, 9]), pair("2", 1, [12, 12], [11, 10])]), none, [], kg, NOW);
    expect(ls.map((l) => [l.side, l.to, !!l.held])).toEqual([["left", 20, true], ["right", 20, false]]);
    // Once, in one workout, isn't a pattern: it's just more sets.
    const once = myLifts(rec([pair("1", 1, [12, 12], [12, 12])]), none, [], kg, NOW);
    expect(once).toHaveLength(1);
    expect(once[0].sets).toBe("4 sets of 8-12");
  });
  it("starts lighter after time off, unless they turned that off", () => {
    const r = rec([bench("1", 30, 100, [10, 10, 10])]);
    const l = myLifts(r, none, [], kg, NOW)[0];
    expect(l.to).toBe(90);
    expect(l.why).toMatch(/^4 weeks since your last workout, so start lighter\./);
    expect(myLifts(r, none, [], { ...kg, comeback: false }, NOW)[0].to).toBe(100);
  });
  it("rounds in pounds for pound lifters", () => {
    const lb = (x: number) => x * 0.45359237;
    expect(myLifts(rec([bench("1", 1, lb(135), [12, 12, 12])]), none, [], { units: "lb" }, NOW)[0]).toMatchObject({ to: 140, delta: 5, load: "45 + 2.5 a side" });
  });
});

describe("the workout log", () => {
  it("edits and deletes in Hevy are followed, and repeats change nothing", () => {
    const r = rec([bench("1", 5, 60, [12, 12, 12]), bench("2", 2, 62.5, [12, 12, 12])]);
    expect(merge(r, [{ type: "updated", workout: bench("2", 2, 62.5, [12, 12, 12]) }])).toBe(0);
    expect(merge(r, [{ type: "updated", workout: bench("2", 2, 62.5, [9, 8, 8]) }])).toBe(1);
    expect(myLifts(r, none, [], kg, NOW)[0].to).toBe(62.5);
    expect(merge(r, [{ type: "deleted", id: "2" }])).toBe(1);
    expect(r.workouts.map((w) => w.id)).toEqual(["1"]);
    // An event without its exercises says nothing about the sets.
    merge(r, [{ type: "updated", workout: { id: "1" } as Workout }]);
    expect(r.workouts).toHaveLength(1);
  });
  it("keeps the newest workouts only", () => {
    const r = rec(Array.from({ length: WORKOUTS_KEPT + 5 }, (_, i) => bench(`w${i}`, i + 1, 60, [10])));
    expect(r.workouts).toHaveLength(WORKOUTS_KEPT);
    expect(r.workouts[0].id).toBe("w0");
  });
  it("hears a word typed in a note, keeps only the answer, and ignores a standing cue", () => {
    const noted = (id: string, ago: number, note: string) => wk(id, ago, [["B", "Bench Press (Barbell)", [[60, 10], [60, 10]], note]]);
    expect(myLifts(rec([noted("1", 1, "too heavy")]), none, [], kg, NOW)[0].to).toBe(57.5);
    const cue = "Keep elbows tucked or the shoulder hurts";
    const r = rec([noted("1", 3, cue), noted("2", 1, cue)]);
    expect(r.workouts[0].lifts[0].reply).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain("elbows");
    expect(compact(noted("3", 1, "NextSet: Did 10. Type “too heavy” here.")).lifts[0].reply).toBeUndefined();
  });
});

describe("keeping the log up to date", () => {
  const template: ExerciseTemplate = { id: "B", title: "Bench Press (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "chest" };
  let workouts: Workout[], events: Array<{ type: string; id?: string; workout?: Workout }>, routine: Routine;
  const client = () =>
    ({
      recentWorkouts: async (n: number) => workouts.slice(0, n),
      workoutEventsSince: async () => events,
      getTemplate: async () => template,
      latestWorkout: async () => workouts[0] ?? null,
      getWorkout: async (id: string) => [...events.map((e) => e.workout), ...workouts].find((w) => w?.id === id),
      getRoutine: async () => structuredClone(routine),
      putRoutine: async (_: string, b: { routine: Routine }) => ((routine = { ...routine, ...b.routine }), routine),
      exerciseHistory: async () => [],
    }) as unknown as HevyClient;
  const user: UserRecord = { userId: "U", username: "l", profilePic: null, tokens: "x", units: "kg", askFirst: false, connectedAt: new Date(Date.now() - 864e5).toISOString(), setupDone: true };
  const b = (id: string, hours: number, w: number, reps: number[], rid?: string): Workout => ({ ...wk(id, 0, [["B", "Bench Press (Barbell)", reps.map((r) => [w, r] as [number, number])]], rid), start_time: new Date(Date.now() - hours * 36e5).toISOString(), end_time: new Date(Date.now() - hours * 36e5).toISOString(), created_at: new Date(Date.now() - hours * 36e5).toISOString() });
  beforeEach(async () => {
    setKV(new MemoryKV());
    await saveUser(user);
    routine = { id: "R", title: "Push", exercises: [{ exercise_template_id: "B", title: "Bench Press (Barbell)", sets: [1, 2].map(() => ({ type: "normal", weight_kg: 60, reps: null, rep_range: { start: 8, end: 12 } })) }] };
    workouts = [b("old", 72, 60, [12, 12])];
    events = [];
  });

  it("has targets from the first moment, with no routine at all", async () => {
    await syncUser("U", client());
    const l = myLifts((await getLifts("U"))!, await getRules("U"), await listChanges("U"), user);
    expect(l[0]).toMatchObject({ to: 62.5, title: "Bench Press (Barbell)" });
    expect(l[0].routine).toBeUndefined();
  });
  it("a workout that didn't come from a routine moves the target", async () => {
    await syncUser("U", client());
    events = [{ type: "updated", workout: b("free", 1, 62.5, [12, 12]) }];
    expect((await syncUser("U", client())).changed).toBe(true);
    expect(myLifts((await getLifts("U"))!, await getRules("U"), [], user)[0].to).toBe(65);
    expect((await syncUser("U", client())).changed).toBe(false);
  });
  it("a lift last done from a routine shows that routine's target", async () => {
    const rr = await buildRoutineRules(client(), routine, undefined, "kg");
    await updateRules("U", (r) => void (r.routines.R = { ...rr, enabled: true }));
    await syncUser("U", client());
    events = [{ type: "updated", workout: b("r1", 1, 60, [12, 12], "R") }];
    await syncUser("U", client());
    const l = myLifts((await getLifts("U"))!, await getRules("U"), await listChanges("U"), user)[0];
    expect(l).toMatchObject({ to: 62.5, routine: { id: "R", title: "Push" } });
    expect(routine.exercises[0].sets[0].weight_kg).toBe(62.5);
  });
  it("a pair in a routine is left and right from its first workout, and matches the routine", async () => {
    routine.exercises = [routine.exercises[0], structuredClone(routine.exercises[0])];
    const rr = await buildRoutineRules(client(), routine, undefined, "kg");
    await updateRules("U", (r) => void (r.routines.R = { ...rr, enabled: true }));
    await syncUser("U", client()); // before this, bench was only ever logged once per workout
    const both = b("r1", 1, 60, [12, 12], "R");
    both.exercises = [both.exercises[0], { ...both.exercises[0], sets: both.exercises[0].sets.map((s) => ({ ...s, reps: 12 })) }];
    events = [{ type: "updated", workout: both }];
    await syncUser("U", client());
    const ls = myLifts((await getLifts("U"))!, await getRules("U"), await listChanges("U"), user);
    expect(ls.map((l) => [l.side, l.to, l.routine?.title])).toEqual([["left", 62.5, "Push"], ["right", 62.5, "Push"]]);
    expect(routine.exercises.map((e) => e.sets[0].weight_kg)).toEqual([62.5, 62.5]);
    // Told that it isn't a pair: one lift again.
    await updateRules("U", (r) => Object.values(r.routines.R.exercises).forEach((e) => (e.side = "none")));
    expect(myLifts((await getLifts("U"))!, await getRules("U"), [], user)).toHaveLength(1);
  });
  it("if the log can't be saved, the same workouts are looked at again next time", async () => {
    await syncUser("U", client());
    const before = (await getUser("U"))!.lastSyncAt;
    events = [{ type: "updated", workout: b("free", 1, 62.5, [12, 12]) }];
    const kv = getKV(), set = kv.set.bind(kv);
    kv.set = async (k: string, ...rest: any[]) => {
      if (k === keys.lifts("U")) throw new Error("storage down");
      return (set as any)(k, ...rest);
    };
    await syncUser("U", client());
    expect((await getUser("U"))!.lastSyncAt).toBe(before);
    kv.set = set;
    await syncUser("U", client());
    expect((await getLifts("U"))!.workouts[0].id).toBe("free");
  });
  it("two writers at once don't lose a workout, and deleting everything removes the log", async () => {
    await logWorkouts("U", client());
    await Promise.all([logWorkouts("U", client(), [{ type: "updated", workout: b("a", 2, 60, [9]) }]), logWorkouts("U", client(), [{ type: "updated", workout: b("c", 1, 60, [10]) }]), updateLifts("U", (r) => void (r.goals.B = { min: 5, max: 7, own: true }))]);
    const r = (await getLifts("U"))!;
    expect(r.workouts.map((w) => w.id)).toEqual(["c", "a", "old"]);
    expect(r.goals.B).toMatchObject({ min: 5, own: true });
    await deleteUserData("U");
    expect(await getLifts("U")).toBeNull();
  });
});
