import type { ExerciseHistoryEntry } from "../types";

/** Epley estimated one-rep max. */
export function e1rm(kg: number, reps: number): number {
  return reps <= 1 ? kg : kg * (1 + reps / 30);
}

/**
 * True when the last `window` sessions brought nothing new: no better estimated
 * one-rep max, and no more total reps at that weight either. The second half
 * matters: 12, 10, 9 then 12, 12, 10 has the same best set but is progress.
 * Needs at least window + 1 sessions.
 */
export function isStalled(history: ExerciseHistoryEntry[], window = 3): { stalled: boolean; best?: number; recent?: number } {
  const bySession = new Map<string, { t: string; best: number; sets: Array<{ kg: number; reps: number }> }>();
  for (const h of history) {
    if (!h.workout_id || h.weight_kg == null || h.reps == null || h.reps <= 0) continue;
    if (h.set_type && h.set_type !== "normal" && h.set_type !== "failure") continue;
    const s = bySession.get(h.workout_id) ?? { t: h.workout_start_time ?? "", best: 0, sets: [] };
    s.best = Math.max(s.best, e1rm(h.weight_kg, h.reps));
    s.sets.push({ kg: h.weight_kg, reps: h.reps });
    bySession.set(h.workout_id, s);
  }
  const sessions = [...bySession.values()].sort((a, b) => a.t.localeCompare(b.t));
  if (sessions.length < window + 1) return { stalled: false };
  const late = sessions.slice(-window), early = sessions.slice(0, -window);
  const recent = Math.max(...late.map((s) => s.best));
  const before = Math.max(...early.map((s) => s.best));
  /** Total reps done at this weight or heavier. */
  const repsAt = (s: (typeof sessions)[number], kg: number) => s.sets.reduce((n, x) => n + (x.kg >= kg - 0.01 ? x.reps : 0), 0);
  const moreReps = late.some((s) => {
    const top = Math.max(...s.sets.map((x) => x.kg));
    return repsAt(s, top) > Math.max(...early.map((e) => repsAt(e, top)));
  });
  return { stalled: recent <= before && !moreReps, best: before, recent };
}
