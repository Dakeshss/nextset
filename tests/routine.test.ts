import { describe, expect, it } from "vitest";
import { applyEdits, mergeNote, mergeNotes, noteList, pairExercises, toPutBody } from "../lib/routine";
import type { Routine, Workout } from "../lib/types";

const routine: Routine = {
  id: "r1",
  title: "Push A",
  folder_id: 4,
  exercises: [
    { index: 0, title: "Bench", exercise_template_id: "B", superset_id: null, rest_seconds: 180, notes: "Pause reps", sets: [{ index: 0, type: "warmup", weight_kg: 40, reps: 8 }, { index: 1, type: "normal", weight_kg: 80, reps: null, rep_range: { start: 6, end: 8 } }] },
    { index: 1, title: "Fly", exercise_template_id: "F", supersets_id: 0, rest_seconds: 60, notes: null, sets: [{ type: "normal", weight_kg: 14, reps: 12 }] },
    { index: 2, title: "Triceps", exercise_template_id: "T", superset_id: 0, rest_seconds: 60, notes: null, sets: [{ type: "normal", weight_kg: 30, reps: 12 }] },
    { index: 3, title: "Bench again", exercise_template_id: "B", superset_id: null, rest_seconds: 120, notes: null, sets: [{ type: "normal", weight_kg: 60, reps: 10 }] },
  ],
};

describe("mergeNotes", () => {
  it("keeps every lifter note and replaces only NextSet's", () => {
    expect(mergeNotes(["A", "NextSet: old", "B"], "new")).toEqual(["A", "B", "NextSet: new"]);
    expect(mergeNotes(["A\nNextSet: legacy"], "new")).toEqual(["A", "NextSet: new"]);
    expect(mergeNotes(["NextSet: old"], null)).toEqual([]);
  });
  it("reads pinned_notes, falling back to the old notes string", () => {
    expect(noteList({ pinned_notes: [{ content: "x" }], notes: "ignored" })).toEqual(["x"]);
    expect(noteList({ notes: "y" })).toEqual(["y"]);
    expect(noteList({ pinned_notes: [] , notes: "y"})).toEqual([]);
  });
});

describe("mergeNote", () => {
  it("adds a NextSet line under the lifter's note", () => {
    expect(mergeNote("Pause reps", "Next: 82.5 kg")).toBe("Pause reps\nNextSet: Next: 82.5 kg");
  });
  it("replaces its own previous line only", () => {
    expect(mergeNote("Pause reps\nNextSet: old", "new")).toBe("Pause reps\nNextSet: new");
  });
  it("handles empty notes and removal", () => {
    expect(mergeNote(null, "x")).toBe("NextSet: x");
    expect(mergeNote("NextSet: old", null)).toBeNull();
  });
});

describe("toPutBody", () => {
  it("keeps every field the API accepts and drops read-only ones", () => {
    const body = toPutBody(routine);
    expect(body.routine.folder_id).toBe(4); // sent back so the routine stays in its folder
    expect(body.routine.exercises).toHaveLength(4);
    expect(body.routine.exercises[0]).toMatchObject({ exercise_template_id: "B", rest_seconds: 180, pinned_notes: [{ content: "Pause reps" }], superset_id: null });
    expect(body.routine.exercises[0]).not.toHaveProperty("notes");
    expect(body.routine.exercises[0].sets[1]).toEqual({ type: "normal", weight_kg: 80, reps: null, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 6, end: 8 } });
    expect(body.routine.exercises[0].sets[0]).not.toHaveProperty("rep_range");
  });
  it("keeps supersets, including the legacy field name", () => {
    const body = toPutBody(routine);
    expect(body.routine.exercises[1].superset_id).toBe(0);
    expect(body.routine.exercises[2].superset_id).toBe(0);
  });
});

describe("pairExercises", () => {
  it("matches repeated exercises by order of appearance", () => {
    const workout: Workout = { id: "w", routine_id: "r1", exercises: [{ exercise_template_id: "B", sets: [] }, { exercise_template_id: "F", sets: [] }, { exercise_template_id: "B", sets: [{ weight_kg: 60, reps: 10 }] }] };
    const pairs = pairExercises(routine, workout);
    expect(pairs.map((p) => p.index)).toEqual([0, 1, 3]);
    expect(pairs[2].done.sets[0].weight_kg).toBe(60);
  });
});

describe("applyEdits", () => {
  it("changes only the edited exercise and leaves the original untouched", () => {
    const next = applyEdits(routine, [{ index: 0, exercise_template_id: "B", sets: [{ type: "normal", weight_kg: 82.5, rep_range: { start: 6, end: 8 } }], note: "Next: 82.5 kg" }]);
    expect(next.exercises[0].sets[0].weight_kg).toBe(82.5);
    expect(noteList(next.exercises[0])).toEqual(["Pause reps", "NextSet: Next: 82.5 kg"]);
    expect(next.exercises[1]).toEqual(routine.exercises[1]);
    expect(routine.exercises[0].sets[1].weight_kg).toBe(80);
  });
  it("finds an exercise that moved", () => {
    const moved: Routine = { ...routine, exercises: [routine.exercises[1], routine.exercises[0]] };
    const next = applyEdits(moved, [{ index: 0, exercise_template_id: "B", sets: [{ type: "normal", weight_kg: 85 }], note: null }]);
    expect(next.exercises[1].sets[0].weight_kg).toBe(85);
    expect(next.exercises[0].exercise_template_id).toBe("F");
  });
});

describe("applyEdits with a deleted side", () => {
  it("skips the edit instead of writing the left side's weights onto the right", () => {
    const ex = (kg: number) => ({ index: 0, title: "Row", exercise_template_id: "ROW", superset_id: null, rest_seconds: 60, sets: [{ type: "normal", weight_kg: kg, reps: 10 }] });
    const r = { id: "R", title: "U", exercises: [ex(40)] }; // only one copy left
    const out = applyEdits(r as any, [{ index: 1, exercise_template_id: "ROW", sets: [{ type: "normal", weight_kg: 99, reps: 10 }], note: null, occurrence: 1 }]);
    expect(out.exercises[0].sets[0].weight_kg).toBe(40);
  });
});
