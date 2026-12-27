import type { Routine, RoutineExercise, RoutineSet, Workout, WorkoutExercise } from "./types";

export const NOTE_PREFIX = "NextSet:";

/** Replace NextSet's own line in a note, keeping the lifter's text. */
export function mergeNote(existing: string | null | undefined, line: string | null): string | null {
  const kept = (existing ?? "")
    .split("\n")
    .filter((l) => !l.trim().startsWith(NOTE_PREFIX))
    .join("\n")
    .trimEnd();
  if (!line) return kept || null;
  return kept ? `${kept}\n${NOTE_PREFIX} ${line}` : `${NOTE_PREFIX} ${line}`;
}

function cleanSet(s: RoutineSet): RoutineSet {
  const out: RoutineSet = {
    type: s.type ?? "normal",
    weight_kg: s.weight_kg ?? null,
    reps: s.reps ?? null,
    distance_meters: s.distance_meters ?? null,
    duration_seconds: s.duration_seconds ?? null,
    custom_metric: s.custom_metric ?? null,
  };
  if (s.rep_range && (s.rep_range.start != null || s.rep_range.end != null)) out.rep_range = { start: s.rep_range.start ?? null, end: s.rep_range.end ?? null };
  return out;
}

/** The body for PUT /v1/routines/{id}: every field the API accepts, unchanged unless we changed it. */
export function toPutBody(r: Routine) {
  return {
    routine: {
      title: r.title,
      ...(r.notes != null ? { notes: r.notes } : {}),
      exercises: r.exercises.map((e) => ({
        exercise_template_id: e.exercise_template_id,
        superset_id: e.superset_id ?? e.supersets_id ?? null,
        rest_seconds: e.rest_seconds ?? null,
        notes: e.notes ?? null,
        sets: e.sets.map(cleanSet),
      })),
    },
  };
}

/** Pair each routine exercise with the matching exercise in the workout (n-th occurrence of the same template). */
export function pairExercises(routine: Routine, workout: Workout): Array<{ index: number; routineEx: RoutineExercise; done: WorkoutExercise }> {
  const seenR = new Map<string, number>();
  const pairs: Array<{ index: number; routineEx: RoutineExercise; done: WorkoutExercise }> = [];
  routine.exercises.forEach((routineEx, index) => {
    const n = seenR.get(routineEx.exercise_template_id) ?? 0;
    seenR.set(routineEx.exercise_template_id, n + 1);
    const matches = workout.exercises.filter((w) => w.exercise_template_id === routineEx.exercise_template_id);
    const done = matches[n];
    if (done) pairs.push({ index, routineEx, done });
  });
  return pairs;
}

export interface ExerciseEdit {
  index: number;
  exercise_template_id: string;
  sets: RoutineSet[];
  note: string | null;
  /** Set the note exactly (used by undo) instead of merging a NextSet line. */
  exactNote?: boolean;
  /** Which copy of this exercise it was (0 = first), for routines that list it twice. */
  occurrence?: number;
}

/** How many earlier exercises in the list share this one's template. */
export function occurrenceOf(exercises: { exercise_template_id: string }[], index: number): number {
  const id = exercises[index]?.exercise_template_id;
  return exercises.slice(0, index).filter((e) => e.exercise_template_id === id).length;
}

/** Apply edits to a fresh copy of the routine. Edits whose exercise moved are matched by template id. */
export function applyEdits(routine: Routine, edits: ExerciseEdit[]): Routine {
  const next: Routine = structuredClone(routine);
  for (const e of edits) {
    let target = next.exercises[e.index];
    if (!target || target.exercise_template_id !== e.exercise_template_id) {
      // The routine changed since: find the same copy of this exercise (left stays left).
      const copies = next.exercises.filter((x) => x.exercise_template_id === e.exercise_template_id);
      target = (copies[e.occurrence ?? 0] ?? copies[0]) as RoutineExercise;
    }
    if (!target) continue;
    target.sets = e.sets.map((s) => ({ ...s }));
    target.notes = e.exactNote ? e.note : mergeNote(target.notes, e.note);
  }
  return next;
}

export function ruleKey(routineId: string, index: number, templateId: string): string {
  return `${routineId}:${index}:${templateId}`;
}
