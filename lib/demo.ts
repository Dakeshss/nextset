import { ease, progress } from "./rules/engine";
import { loadText } from "./loading";
import type { LiftsRecord, LoggedWorkout } from "./lifts";
import { evenOutSides } from "./sides";
import type { ChangeItem, ChangeRecord, RulesRecord } from "./store";
import { scaleWarmups } from "./warmups";
import type { RoutineExercise, RuleConfig, RuleState, WorkoutExercise } from "./types";

/**
 * Six weeks of example training, run through the real rules engine, for the
 * public demo page. Nothing here comes from a real account.
 */
type Day = "push" | "pull" | "legs";
interface Lift {
  id: string;
  day: Day;
  tid?: string;
  side?: "left" | "right";
  title: string;
  rule: RuleConfig;
  routine: RoutineExercise;
  reps: number[][]; // reps per working set, per session
  /** Reps you can do at a weight in session i, once the fixed reps run out. */
  capacity: (kg: number, i: number) => number;
}

const sets = (n: number, kg: number, reps: number | null, range?: [number, number]) =>
  Array.from({ length: n }, () => ({ type: "normal", weight_kg: kg, reps: range ? null : reps, rep_range: range ? { start: range[0], end: range[1] } : null }));

function lifts(): Lift[] {
  return [
    {
      id: "demo-bench",
      day: "push",
      title: "Bench Press (Barbell)",
      rule: { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 },
      routine: { exercise_template_id: "demo-bench", sets: [{ type: "warmup", weight_kg: 40, reps: 8 }, ...sets(3, 60, null, [8, 12])] },
      reps: [[10, 9, 9], [11, 10, 10], [12, 11, 11], [12, 12, 12], [9, 8, 8], [10, 10, 9], [11, 11, 10], [12, 12, 11], [12, 12, 12], [9, 9, 8], [10, 10, 9], [12, 12, 11]],
      capacity: (kg, i) => Math.floor(13.2 + 0.7 * (i - 12) - 1.3 * (kg - 65)),
    },
    {
      id: "demo-squat",
      day: "legs",
      title: "Squat (Barbell)",
      rule: { kind: "linear", increment: 5, roundStep: 2.5, targetReps: 5 },
      routine: { exercise_template_id: "demo-squat", sets: sets(5, 100, 5) },
      reps: [[5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 4], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 4, 4], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 3], [5, 5, 5, 5, 5]],
      capacity: (kg, i) => Math.floor(6.4 + 0.5 * (i - 12) - 0.35 * (kg - 140)),
    },
    {
      id: "demo-legpress",
      day: "legs",
      title: "Leg Press (Machine)",
      rule: { kind: "double", increment: 5, roundStep: 5, repMin: 8, repMax: 12 },
      routine: { exercise_template_id: "demo-legpress", sets: sets(3, 120, null, [8, 12]) },
      reps: [],
      capacity: (kg, i) => Math.floor(9.6 + 0.8 * i - 0.42 * (kg - 120)),
    },
    {
      id: "demo-pulldown",
      day: "pull",
      title: "Lat Pulldown (Cable)",
      rule: { kind: "linear", increment: 2.5, roundStep: 2.5, targetReps: 8 },
      routine: { exercise_template_id: "demo-pulldown", sets: sets(3, 50, 8) },
      reps: [[8, 8, 8], [8, 8, 8], [8, 8, 8], [8, 8, 7], [8, 7, 6], [8, 7, 6], [8, 8, 8], [8, 8, 8], [8, 8, 8], [8, 8, 7], [8, 8, 8], [8, 8, 8]],
      capacity: (kg, i) => Math.floor(9 + 0.5 * (i - 12) - 1.1 * (kg - 67.5)),
    },
    {
      id: "demo-ohp",
      day: "push",
      title: "Overhead Press (Barbell)",
      rule: { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 6, repMax: 10 },
      routine: { exercise_template_id: "demo-ohp", sets: sets(3, 40, null, [6, 10]) },
      reps: [[8, 7, 7], [9, 8, 8], [10, 10, 10], [7, 6, 6], [8, 7, 6], [8, 7, 7], [8, 7, 7], [8, 8, 7], [8, 7, 7], [8, 8, 7], [8, 7, 7], [8, 8, 7]],
      capacity: (kg, i) => Math.floor(8.4 + 0.25 * (i - 12) - 1.4 * (kg - 42.5)),
    },
    {
      id: "demo-row-l",
      day: "pull",
      tid: "demo-row",
      side: "left",
      title: "Single Arm Row (Dumbbell)",
      rule: { kind: "double", increment: 2, roundStep: 2, repMin: 8, repMax: 12 },
      routine: { exercise_template_id: "demo-row", sets: sets(3, 22, null, [8, 12]) },
      reps: [],
      capacity: (kg, i) => Math.floor(9.4 + 0.5 * i - 1.5 * (kg - 22)),
    },
    {
      id: "demo-row-r",
      day: "pull",
      tid: "demo-row",
      side: "right",
      title: "Single Arm Row (Dumbbell)",
      rule: { kind: "double", increment: 2, roundStep: 2, repMin: 8, repMax: 12 },
      routine: { exercise_template_id: "demo-row", sets: sets(3, 22, null, [8, 12]) },
      reps: [],
      capacity: (kg, i) => Math.floor(11.8 + 0.3 * i - 1.5 * (kg - 22)),
    },
  ];
}

const DAYS: Array<{ day: Day; title: string; at: number }> = [
  { day: "push", title: "Push A", at: 0 },
  { day: "pull", title: "Pull A", at: 1 },
  { day: "legs", title: "Legs A", at: 2 },
];
export const DEMO_NOW = "2026-12-28T08:00:00Z";
const SCRIPTED = 12;

/** The example lifter's training so far. `finishNext` adds one more workout. */
export interface DemoWorld {
  routine: Record<string, RoutineExercise>;
  state: Record<string, RuleState>;
  done: Record<Day, number>;
  /** Newest first, like the real history. */
  changes: ChangeRecord[];
  stallSeen: Record<string, string>;
}

function train(w: DemoWorld, day: Day, date: Date): DemoWorld {
  const ls = lifts().filter((l) => l.day === day);
  const i = w.done[day];
  const routine = { ...w.routine };
  const state = { ...w.state };
  const items: ChangeItem[] = [];
  for (const [index, l] of ls.entries()) {
    const before = routine[l.id];
    const working = before.sets.filter((s) => s.type === "normal");
    const kg = working[0].weight_kg!;
    const cap = working[0].rep_range?.end ?? working[0].reps ?? 12;
    const reps = l.reps[i] ?? working.map((_, k) => Math.max(3, Math.min(cap, l.capacity(kg, i) - (k === working.length - 1 ? 1 : 0))));
    const done: WorkoutExercise = { exercise_template_id: l.tid ?? l.id, sets: reps.map((r) => ({ type: "normal", weight_kg: kg, reps: r })) };
    const r = progress(before, done, l.rule, state[l.id] ?? {}, "kg");
    // The overhead press has made no new best for a while by the end: show the stuck-lift choices.
    const stall = l.id === "demo-ohp" && i >= SCRIPTED - 3 && kg === 42.5 && !r.changed && !w.stallSeen[l.id] ? "No new best in 3 sessions (best estimated 1RM 53.8 kg)." : undefined;
    items.push({ side: l.side, index, templateId: l.tid ?? l.id, title: l.title, ruleKind: l.rule.kind, changed: r.changed, before: before.sets, after: r.sets, reason: r.reason, stall, prevState: state[l.id] ?? {}, nextState: r.state, done: done.sets.map((s) => ({ weight_kg: s.weight_kg ?? null, reps: s.reps ?? null })) });
    state[l.id] = r.state;
  }
  evenOutSides(items, () => true, "kg");
  for (const [k, l] of ls.entries()) {
    const it = items[k];
    if (it.changed && l.title.includes("Barbell")) it.load = loadText(it.after.filter((s) => s.type === "normal")[0].weight_kg!, "kg") ?? undefined;
    if (it.changed) it.after = scaleWarmups(it.before, it.after, l.rule.roundStep, "kg");
    routine[l.id] = { ...routine[l.id], sets: it.after };
  }
  const title = DAYS.find((d) => d.day === day)!.title;
  const change: ChangeRecord = { id: `demo-${day}-${i}`, userId: "demo", workoutId: `demo-${day}-w${i}`, routineId: day, workoutTitle: title, routineTitle: title, createdAt: date.toISOString(), status: items.some((x) => x.changed) ? "applied" : "nochange", items, edits: [] };
  return { ...w, routine, state, done: { ...w.done, [day]: i + 1 }, changes: [change, ...w.changes] };
}

export function demoWorld(now = new Date(DEMO_NOW)): DemoWorld {
  let w: DemoWorld = { routine: Object.fromEntries(lifts().map((l) => [l.id, structuredClone(l.routine)])), state: {}, done: { push: 0, pull: 0, legs: 0 }, changes: [], stallSeen: {} };
  for (let i = 0; i < SCRIPTED; i++) for (const d of DAYS) w = train(w, d.day, new Date(now.getTime() - ((SCRIPTED - 1 - i) * 3.5 + 3 - d.at) * 864e5 + (i === SCRIPTED - 1 ? 0 : 1)));
  return w;
}

/** Whichever routine is up next, trained for real by the rules engine. */
export function finishNext(w: DemoWorld): { world: DemoWorld; title: string } {
  const day = [...DAYS].sort((a, b) => w.done[a.day] - w.done[b.day] || a.at - b.at)[0];
  const last = Date.parse(w.changes[0].createdAt);
  return { world: train(w, day.day, new Date(last + 864e5)), title: day.title };
}

export function demoRules(w: DemoWorld): RulesRecord {
  return {
    routines: Object.fromEntries(
      DAYS.map(({ day, title }) => [
        day,
        {
          routineId: day,
          title,
          enabled: true,
          exercises: Object.fromEntries(lifts().filter((l) => l.day === day).map((l, index) => [`${index}:${l.tid ?? l.id}`, { title: l.title, templateId: l.tid ?? l.id, index, rule: l.rule, state: w.state[l.id] ?? {}, stallSeen: w.stallSeen[l.id] }])),
        },
      ]),
    ),
  } as RulesRecord;
}

/** The workouts behind My lifts: everything above, plus one built as they went in a hotel gym. */
export function demoLifts(w: DemoWorld): LiftsRecord {
  const from = w.changes
    .filter((c) => !c.kind)
    .map((c): LoggedWorkout => ({ id: c.workoutId, at: Date.parse(c.createdAt), routineId: c.routineId, lifts: c.items.map((i) => ({ t: i.templateId, title: i.title, sets: i.done!.map((d) => ({ kg: d.weight_kg, reps: d.reps ?? 0 })) })) }));
  const last = from.find((x) => x.id === `demo-legs-w${SCRIPTED - 1}`)!.at;
  const free = (id: string, days: number, lifts: Array<[string, string, Array<[number | null, number]>]>): LoggedWorkout => ({ id, at: last + days * 864e5, lifts: lifts.map(([t, title, s]) => ({ t, title, sets: s.map(([kg, reps]) => ({ kg, reps })) })) });
  const workouts = [
    ...from,
    free("demo-free-2", 0.2, [["demo-incline", "Incline Bench Press (Dumbbell)", [[26, 12], [26, 12], [26, 12]]], ["demo-crunch", "Cable Crunch", [[35, 14], [35, 13], [35, 12]]], ["demo-pullup", "Pull Up", [[null, 9], [null, 8], [null, 7]]]]),
    free("demo-free-1", -6.8, [["demo-incline", "Incline Bench Press (Dumbbell)", [[26, 11], [26, 10], [26, 10]]], ["demo-crunch", "Cable Crunch", [[35, 13], [35, 12], [35, 12]]], ["demo-pullup", "Pull Up", [[null, 8], [null, 8], [null, 7]]]]),
  ].sort((a, b) => b.at - a.at);
  const info = { "demo-incline": { type: "weight_reps", equipment: "dumbbell", muscle: "chest" }, "demo-crunch": { type: "weight_reps", equipment: "machine", muscle: "abdominals" }, "demo-pullup": { type: "bodyweight_reps", equipment: "none", muscle: "lats" } };
  const goals = { "demo-incline": { min: 8, max: 12 }, "demo-crunch": { min: 12, max: 15 } };
  return { v: 1, workouts, info, goals, since: 0 };
}

/** The lifter's answer to the stuck overhead press. */
export function demoAnswer(w: DemoWorld, choice: "drop" | "range" | "keep"): DemoWorld {
  const l = lifts().find((x) => x.id === "demo-ohp")!;
  const latest = w.changes.find((c) => c.routineId === "push" && !c.kind)!;
  const seen = { ...w.stallSeen, [l.id]: latest.id };
  if (choice === "keep") return { ...w, stallSeen: seen };
  const before = w.routine[l.id];
  const r =
    choice === "drop"
      ? ease(before, l.rule, w.state[l.id] ?? {}, "kg", 0.9, "You chose to drop back and build up.")
      : { changed: true, sets: before.sets.map((s) => ({ ...s, rep_range: { start: 6, end: 13 } })), reason: "You chose a wider range: 6-13 reps at the same weight. It goes up once every set reaches 13.", state: { ...w.state[l.id], fails: 0 } };
  const item: ChangeItem = { index: 1, templateId: l.id, title: l.title, ruleKind: l.rule.kind, changed: true, before: before.sets, after: r.sets, reason: r.reason, prevState: w.state[l.id] ?? {}, nextState: r.state, load: choice === "drop" ? (loadText(r.sets[0].weight_kg!, "kg") ?? undefined) : undefined };
  const change: ChangeRecord = { ...latest, id: `demo-reset-${w.changes.length}`, workoutId: `demo-reset-${w.changes.length}`, workoutTitle: choice === "drop" ? "Overhead Press: dropped back to build up" : "Overhead Press: wider rep range", kind: "reset", status: "applied", items: [item], createdAt: new Date(Date.parse(w.changes[0].createdAt) + 36e5).toISOString() };
  return { ...w, stallSeen: seen, routine: { ...w.routine, [l.id]: { ...before, sets: r.sets } }, state: { ...w.state, [l.id]: r.state }, changes: [change, ...w.changes] };
}

export function demoUndo(w: DemoWorld, id: string): DemoWorld {
  const c = w.changes.find((x) => x.id === id);
  if (!c) return w;
  const routine = { ...w.routine }, state = { ...w.state };
  for (const l of lifts()) {
    const it = c.items.find((i) => i.templateId === (l.tid ?? l.id) && i.side === l.side);
    if (!it) continue;
    routine[l.id] = { ...routine[l.id], sets: it.before };
    state[l.id] = it.prevState;
  }
  return { ...w, routine, state, changes: w.changes.map((x) => (x.id === id ? { ...x, status: "undone" as const } : x)) };
}

/** Oldest first, for the Progress page. */
export const demoChanges = (now?: Date): ChangeRecord[] => [...demoWorld(now).changes].reverse();

/** The left/right pair, session by session, for the landing page. */
export function demoPair() {
  return demoChanges()
    .filter((c) => c.routineId === "pull")
    .map((c) => {
      const l = c.items.find((i) => i.side === "left")!, r = c.items.find((i) => i.side === "right")!;
      const reps = (i: ChangeItem) => i.done!.map((d) => d.reps ?? 0);
      const kg = l.done![0].weight_kg!;
      return { left: reps(l), right: reps(r), kg, earned: r.earnedKg, leftFull: reps(l).every((x) => x >= 12), rightFull: reps(r).every((x) => x >= 12), next: l.after.find((s) => s.type === "normal")!.weight_kg! };
    });
}
