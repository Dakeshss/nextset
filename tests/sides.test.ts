import { describe, expect, it } from "vitest";
import { demoChanges } from "../lib/demo";
import { summarize } from "../lib/progress";
import { applyEdits, occurrenceOf } from "../lib/routine";
import { autoSides, evenOutSides, resolveSide } from "../lib/sides";
import type { ChangeItem } from "../lib/store";
import type { Routine } from "../lib/types";

const it_ = (side: "left" | "right", before: number, after: number): ChangeItem => ({
  side, index: side === "left" ? 1 : 2, templateId: "ROW", title: "Seated Row", ruleKind: "double", changed: before !== after,
  before: [{ type: "normal", weight_kg: before, reps: null }], after: [{ type: "normal", weight_kg: after, reps: null }],
  reason: "r", prevState: {}, nextState: {},
});

describe("sides", () => {
  it("auto-pairs an exercise listed exactly twice", () => {
    const m = autoSides([{ exercise_template_id: "A" }, { exercise_template_id: "ROW" }, { exercise_template_id: "ROW" }, { exercise_template_id: "B" }, { exercise_template_id: "C" }, { exercise_template_id: "C" }, { exercise_template_id: "C" }]);
    expect([...m]).toEqual([[1, "left"], [2, "right"]]);
    expect(resolveSide({ index: 1, side: "none" }, m)).toBeUndefined();
    expect(resolveSide({ index: 5, side: "right" }, m)).toBe("right");
  });
  it("holds the stronger side until the weaker one earns the jump", () => {
    const [l, r] = evenOutSides([it_("left", 50, 52.5), it_("right", 50, 50)], () => true, "kg");
    expect(l.after[0].weight_kg).toBe(50);
    expect(l.changed).toBe(false);
    expect(l.heldForSide).toBe(true);
    expect(l.reason).toMatch(/until your right side gets there too/);
    expect(r.after[0].weight_kg).toBe(50);
  });
  it("lets both go up together, and never lowers a side", () => {
    const [l, r] = evenOutSides([it_("left", 50, 52.5), it_("right", 50, 52.5)], () => true, "kg");
    expect([l.after[0].weight_kg, r.after[0].weight_kg]).toEqual([52.5, 52.5]);
    const [a] = evenOutSides([it_("left", 55, 57.5), it_("right", 50, 50)], () => true, "kg");
    expect(a.after[0].weight_kg).toBe(55);
  });
  it("independent mode leaves sides alone", () => {
    const [l] = evenOutSides([it_("left", 50, 52.5), it_("right", 50, 50)], () => false, "kg");
    expect(l.after[0].weight_kg).toBe(52.5);
  });
  it("edits land on the right copy even after the routine is reordered", () => {
    const sets = (kg: number) => [{ type: "normal", weight_kg: kg, reps: 10 }];
    const ex = (id: string, kg: number) => ({ index: 0, title: id, exercise_template_id: id, superset_id: null, rest_seconds: 60, notes: null, sets: sets(kg) });
    const old: Routine = { id: "R", title: "U", exercises: [ex("A", 1), ex("ROW", 40), ex("ROW", 40)] };
    expect(occurrenceOf(old.exercises, 2)).toBe(1);
    const moved: Routine = { ...old, exercises: [ex("ROW", 40), ex("ROW", 40), ex("A", 1)] };
    const out = applyEdits(moved, [{ index: 2, exercise_template_id: "ROW", sets: sets(42), note: null, occurrence: 1 }]);
    expect(out.exercises.map((e) => e.sets[0].weight_kg)).toEqual([40, 42, 1]);
  });
  it("progress page splits sides and reports the gap", () => {
    const s = summarize(demoChanges());
    expect(s.pairs).toHaveLength(1);
    const p = s.pairs[0];
    expect(p.left.side).toBe("left");
    expect(p.right.side).toBe("right");
    expect(p.gap).toBeGreaterThanOrEqual(0);
    expect(s.exercises.filter((e) => e.templateId === "demo-row")).toHaveLength(2);
    // Kept even: both sides' targets match at every session.
    p.left.sessions.forEach((x, i) => expect(x.afterKg).toBe(p.right.sessions[i].afterKg));
  });
});
