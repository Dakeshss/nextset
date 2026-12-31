// Shapes taken from the Hevy public API (https://developers.hevy.com/docs).

export type SetType = "normal" | "warmup" | "dropset" | "failure";

export interface RepRange {
  start?: number | null;
  end?: number | null;
}

export interface RoutineSet {
  index?: number;
  type?: SetType | string;
  weight_kg?: number | null;
  reps?: number | null;
  rep_range?: RepRange | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  custom_metric?: number | null;
}

export interface RoutineExercise {
  index?: number;
  title?: string;
  rest_seconds?: number | null;
  /** Deprecated by Hevy in favour of pinned_notes; still read as a fallback. */
  notes?: string | null;
  pinned_notes?: Array<{ id?: string; content: string; created_at?: string }> | null;
  exercise_template_id: string;
  superset_id?: number | null;
  supersets_id?: number | null; // legacy spelling seen in some responses
  sets: RoutineSet[];
}

export interface Routine {
  id: string;
  title: string;
  folder_id?: number | null;
  notes?: string | null;
  updated_at?: string;
  created_at?: string;
  exercises: RoutineExercise[];
}

export interface WorkoutSet {
  index?: number;
  type?: SetType | string;
  weight_kg?: number | null;
  reps?: number | null;
  rpe?: number | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  custom_metric?: number | null;
}

export interface WorkoutExercise {
  index?: number;
  title?: string;
  notes?: string | null;
  pinned_notes?: Array<{ id?: string; content: string }>;
  exercise_template_id: string;
  superset_id?: number | null;
  sets: WorkoutSet[];
}

export interface Workout {
  id: string;
  title?: string;
  description?: string | null;
  routine_id?: string | null;
  start_time?: string;
  end_time?: string;
  created_at?: string;
  exercises: WorkoutExercise[];
}

export interface ExerciseTemplate {
  id: string;
  title?: string;
  type?: string; // "weight_reps", "reps_only", "duration", ...
  primary_muscle_group?: string;
  equipment?: string;
  is_custom?: boolean;
}

export interface ExerciseHistoryEntry {
  workout_id?: string;
  workout_start_time?: string;
  exercise_template_id?: string;
  weight_kg?: number | null;
  reps?: number | null;
  rpe?: number | null;
  set_type?: string;
}

export type Units = "kg" | "lb";

/** The reps a lifter wants to work in, e.g. 6 to 8. */
export interface RepGoal {
  min: number;
  max: number;
}

export type RuleKind = "double" | "linear" | "rpe" | "topset" | "gzclp" | "hold";

export interface RuleConfig {
  kind: RuleKind;
  /** Weight added on success, in the user's units. */
  increment: number;
  /** Smallest plate step the weight is rounded to, in the user's units. */
  roundStep: number;
  /** Double progression: bottom and top of the rep range. */
  repMin?: number;
  repMax?: number;
  /** Linear and top set: reps every working set must hit. */
  targetReps?: number;
  /** RPE rule: target RPE for working sets. */
  targetRpe?: number;
  /** Top set: back-off weight as a fraction of the top set. */
  backoffPct?: number;
  /** Fraction removed on a deload, e.g. 0.1. */
  deloadPct?: number;
  /** Consecutive failed sessions before a deload. */
  failLimit?: number;
  /** GZCLP tier. */
  tier?: "T1" | "T2";
  /** Weights this machine or rack can actually load, in kg (set by the lifter). */
  stackKg?: number[];
  /** Weights the lifter has logged on this exercise, in kg (learned). Filled in at run time. */
  seenKg?: number[];
  /** Change waits for approval in the feed. */
  askFirst?: boolean;
}

export interface RuleState {
  fails?: number;
  /** GZCLP stage index. */
  stage?: number;
  /** Last normal session: working weight and total reps, to spot an off day. */
  lastKg?: number;
  lastReps?: number;
  /** Working sets last session, when they were all at one weight (so reps can be compared like for like). */
  lastSets?: number;
  /** After time off: the weight from before the break, which NextSet is building back to. */
  comebackKg?: number;
  /** The lifter's own notes that were already on this exercise, so only new ones are read as replies. */
  notesSeen?: string[];
}

export interface ProgressResult {
  changed: boolean;
  sets: RoutineSet[];
  reason: string;
  state: RuleState;
}
