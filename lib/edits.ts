import type { ChangeRecord } from "./store";
import type { RoutineSet } from "./types";

const face = (s: RoutineSet | undefined) => (s ? JSON.stringify([s.type ?? "normal", s.weight_kg ?? null, s.reps ?? null, s.rep_range?.start ?? null, s.rep_range?.end ?? null]) : "");

/** Sets that differ between two versions of an exercise: each is one the lifter would have retyped. */
export function setsChanged(before: RoutineSet[], after: RoutineSet[]): number {
  let n = 0;
  for (let i = 0; i < Math.max(before.length, after.length); i++) if (face(before[i]) !== face(after[i])) n++;
  return n;
}

/**
 * How many sets NextSet has updated in Hevy, counted from what it really
 * wrote. Undone, skipped and waiting changes don't count, and neither do notes.
 */
export function setsUpdated(changes: ChangeRecord[], sinceMs = 0): number {
  let n = 0;
  for (const c of changes) {
    if (c.status !== "applied" || Date.parse(c.createdAt) < sinceMs) continue;
    for (const i of c.items) if (i.changed) n += setsChanged(i.before, i.after);
  }
  return n;
}
