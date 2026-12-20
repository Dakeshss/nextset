import type { ExerciseHistoryEntry } from "../types";

/** Epley estimated one-rep max. */
export function e1rm(kg: number, reps: number): number {
  return reps <= 1 ? kg : kg * (1 + reps / 30);
}

/**
 * True when the best e1RM of the last `window` sessions is no higher than
 * the best before them. Needs at least window + 1 sessions.
 */
export function isStalled(history: ExerciseHistoryEntry[], window = 3): { stalled: boolean; best?: number; recent?: number } {
  const bySession = new Map<string, { t: string; best: number }>();
  for (const h of history) {
    if (!h.workout_id || h.weight_kg == null || h.reps == null || h.reps <= 0) continue;
    if (h.set_type && h.set_type !== "normal" && h.set_type !== "failure") continue;
    const v = e1rm(h.weight_kg, h.reps);
    const cur = bySession.get(h.workout_id);
    if (!cur || v > cur.best) bySession.set(h.workout_id, { t: h.workout_start_time ?? "", best: v });
  }
  const sessions = [...bySession.values()].sort((a, b) => a.t.localeCompare(b.t));
  if (sessions.length < window + 1) return { stalled: false };
  const recent = Math.max(...sessions.slice(-window).map((s) => s.best));
  const before = Math.max(...sessions.slice(0, -window).map((s) => s.best));
  return { stalled: recent <= before, best: before, recent };
}
