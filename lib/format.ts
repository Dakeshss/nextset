import type { RoutineSet, Units } from "./types";
import { fmt } from "./units";

const isWorking = (s: RoutineSet) => !s.type || s.type === "normal" || s.type === "failure";

function repsLabel(s: RoutineSet): string {
  if (s.rep_range?.start != null && s.rep_range.end != null) return `${s.rep_range.start}-${s.rep_range.end}`;
  if (s.reps != null) return String(s.reps);
  if (s.duration_seconds != null) return `${s.duration_seconds}s`;
  return "?";
}

/** "3 × 8-12 @ 62.5 kg" — runs of identical working sets joined by commas. */
export function summarizeSets(sets: RoutineSet[], units: Units): string {
  const runs: Array<{ n: number; label: string }> = [];
  for (const s of sets.filter(isWorking)) {
    const label = `${repsLabel(s)} @ ${fmt(s.weight_kg, units)}`;
    const last = runs.at(-1);
    if (last && last.label === label) last.n++;
    else runs.push({ n: 1, label });
  }
  return runs.map((r) => `${r.n} × ${r.label}`).join(", ") || "no working sets";
}

export function when(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
