import type { Routine, RoutineExercise, RoutineSet, Workout, WorkoutExercise } from "./types";

export const NOTE_PREFIX = "NextSet:";
/**
 * The "green light" in the Hevy app: a badge at the end of each managed
 * routine's title. Hevy doesn't return routine notes over the API, so the
 * title is the one place NextSet can show its status without risking the
 * lifter's own text.
 */
export const BADGE = { on: "🟢", waiting: "🟡" } as const;
const BADGE_RE = /(\s*(🟢|🟡))+\s*$/u;

export function withBadge(title: string, badge: string | null): string {
  const base = title.replace(BADGE_RE, "").trimEnd();
  return badge ? `${base} ${badge}` : base;
}

export const plainTitle = (title: string | null | undefined) => withBadge(title ?? "", null);

/** An exercise's notes as a list. Hevy now uses pinned_notes; older data has a single notes string. */
export function noteList(e: Pick<RoutineExercise, "notes" | "pinned_notes">): string[] {
  if (Array.isArray(e.pinned_notes)) return e.pinned_notes.map((n) => n.content).filter((c) => c != null);
  return e.notes ? [e.notes] : [];
}

/** Replace NextSet's own note in the list, keeping every note of the lifter's exactly as it was. */
export function mergeNotes(list: string[], line: string | null): string[] {
  const kept = list
    .map((n) =>
      n
        .split("\n")
        .filter((l) => !l.trim().startsWith(NOTE_PREFIX))
        .join("\n")
        .trimEnd(),
    )
    .filter((n) => n.trim() !== "");
  return line ? [...kept, `${NOTE_PREFIX} ${line}`] : kept;
}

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
      // Leaving folder_id out could move the routine to "My Routines", so send back what Hevy gave us.
      ...(r.folder_id !== undefined ? { folder_id: r.folder_id } : {}),
      exercises: r.exercises.map((e) => ({
        exercise_template_id: e.exercise_template_id,
        superset_id: e.superset_id ?? e.supersets_id ?? null,
        rest_seconds: e.rest_seconds ?? null,
        pinned_notes: noteList(e).map((content) => ({ content })),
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
  /** Set the notes exactly (used by undo) instead of merging a NextSet note. */
  exactNotes?: string[];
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
      // If that copy is gone (one side of a pair deleted), skip rather than write onto the other side.
      target = copies[e.occurrence ?? 0] as RoutineExercise;
    }
    if (!target) continue;
    target.sets = e.sets.map((s) => ({ ...s }));
    target.pinned_notes = (e.exactNotes ?? mergeNotes(noteList(target), e.note)).map((content) => ({ content }));
    delete target.notes;
  }
  return next;
}

export function ruleKey(routineId: string, index: number, templateId: string): string {
  return `${routineId}:${index}:${templateId}`;
}
