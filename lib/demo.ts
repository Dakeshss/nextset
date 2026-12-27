import { progress } from "./rules/engine";
import type { ChangeItem, ChangeRecord } from "./store";
import type { RoutineExercise, RuleConfig, RuleState, WorkoutExercise } from "./types";

/**
 * Six weeks of example training, run through the real rules engine, for the
 * public demo page. Nothing here comes from a real account.
 */
interface Lift {
  id: string;
  title: string;
  rule: RuleConfig;
  routine: RoutineExercise;
  reps: number[][]; // reps per working set, per session
}

const sets = (n: number, kg: number, reps: number | null, range?: [number, number]) =>
  Array.from({ length: n }, () => ({ type: "normal", weight_kg: kg, reps: range ? null : reps, rep_range: range ? { start: range[0], end: range[1] } : null }));

function lifts(): Lift[] {
  return [
    {
      id: "demo-bench",
      title: "Bench Press (Barbell)",
      rule: { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 },
      routine: { exercise_template_id: "demo-bench", sets: [{ type: "warmup", weight_kg: 40, reps: 8 }, ...sets(3, 60, null, [8, 12])] },
      reps: [[10, 9, 9], [11, 10, 10], [12, 11, 11], [12, 12, 12], [9, 8, 8], [10, 10, 9], [11, 11, 10], [12, 12, 11], [12, 12, 12], [9, 9, 8], [10, 10, 9], [11, 10, 10]],
    },
    {
      id: "demo-squat",
      title: "Squat (Barbell)",
      rule: { kind: "linear", increment: 5, roundStep: 2.5, targetReps: 5 },
      routine: { exercise_template_id: "demo-squat", sets: sets(5, 100, 5) },
      reps: [[5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 4], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 4, 4], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 5], [5, 5, 5, 5, 3], [5, 5, 5, 5, 5]],
    },
    {
      id: "demo-pulldown",
      title: "Lat Pulldown (Cable)",
      rule: { kind: "linear", increment: 2.5, roundStep: 2.5, targetReps: 8 },
      routine: { exercise_template_id: "demo-pulldown", sets: sets(3, 50, 8) },
      reps: [[8, 8, 8], [8, 8, 8], [8, 8, 8], [8, 8, 7], [8, 7, 6], [8, 7, 6], [8, 8, 8], [8, 8, 8], [8, 8, 8], [8, 8, 7], [8, 8, 8], [8, 8, 8]],
    },
    {
      id: "demo-ohp",
      title: "Overhead Press (Barbell)",
      rule: { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 6, repMax: 10 },
      routine: { exercise_template_id: "demo-ohp", sets: sets(3, 40, null, [6, 10]) },
      reps: [[8, 7, 7], [9, 8, 8], [10, 10, 10], [7, 6, 6], [8, 7, 6], [8, 7, 7], [8, 7, 7], [8, 8, 7], [8, 7, 7], [8, 8, 7], [8, 7, 7], [8, 8, 7]],
    },
  ];
}

export function demoChanges(now = new Date("2026-12-27T08:00:00Z")): ChangeRecord[] {
  const ls = lifts();
  const state: Record<string, RuleState> = {};
  const routine: Record<string, RoutineExercise> = Object.fromEntries(ls.map((l) => [l.id, structuredClone(l.routine)]));
  const sessions = ls[0].reps.length;
  const out: ChangeRecord[] = [];
  for (let i = 0; i < sessions; i++) {
    const date = new Date(now.getTime() - (sessions - 1 - i) * 3.5 * 864e5);
    const items: ChangeItem[] = [];
    for (const [index, l] of ls.entries()) {
      const before = routine[l.id];
      const kg = before.sets.filter((s) => s.type === "normal")[0].weight_kg!;
      const done: WorkoutExercise = { exercise_template_id: l.id, sets: l.reps[i].map((r) => ({ type: "normal", weight_kg: kg, reps: r })) };
      const r = progress(before, done, l.rule, state[l.id] ?? {}, "kg");
      // OHP has made no new best for a while by the end: show the stall flag.
      const stall = l.id === "demo-ohp" && i >= sessions - 3 ? "No new best in 3 sessions (best estimated 1RM 52.5 kg). Consider a deload week or swapping the variation." : undefined;
      items.push({ index, templateId: l.id, title: l.title, ruleKind: l.rule.kind, changed: r.changed, before: before.sets, after: r.sets, reason: r.reason, stall, prevState: state[l.id] ?? {}, nextState: r.state, done: done.sets.map((s) => ({ weight_kg: s.weight_kg ?? null, reps: s.reps ?? null })) });
      state[l.id] = r.state;
      routine[l.id] = { ...before, sets: r.sets };
    }
    out.push({ id: `demo-${i}`, userId: "demo", workoutId: `demo-w${i}`, routineId: "demo", workoutTitle: "Full body A", routineTitle: "Full body A", createdAt: date.toISOString(), status: items.some((x) => x.changed) ? "applied" : "nochange", items, edits: [] });
  }
  return out;
}
