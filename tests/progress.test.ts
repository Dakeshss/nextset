import { describe, expect, it } from "vitest";
import { demoChanges } from "../lib/demo";
import { classify, summarize, topKg } from "../lib/progress";
import type { ChangeItem, ChangeRecord } from "../lib/store";

const item = (b: number, a: number, prev = {}, next = {}): ChangeItem => ({
  index: 0, templateId: "t", title: "Bench", ruleKind: "double", changed: a !== b,
  before: [{ type: "normal", weight_kg: b, reps: 8 }], after: [{ type: "normal", weight_kg: a, reps: 8 }],
  reason: "", prevState: prev, nextState: next,
  done: [{ weight_kg: b, reps: 10 }, { weight_kg: b, reps: 9 }],
});
const rec = (id: string, at: string, items: ChangeItem[], status: ChangeRecord["status"] = "applied"): ChangeRecord => ({
  id, userId: "u", workoutId: "w" + id, workoutTitle: "Upper", routineId: "r", routineTitle: "Upper", createdAt: at, status, items, edits: [],
} as ChangeRecord);

describe("progress", () => {
  it("topKg ignores warm-ups", () => {
    expect(topKg([{ type: "warmup", weight_kg: 100, reps: 5 }, { type: "normal", weight_kg: 60, reps: 8 }])).toBe(60);
  });
  it("classifies outcomes", () => {
    expect(classify(item(60, 62.5))).toBe("hit");
    expect(classify(item(60, 55))).toBe("deload");
    expect(classify(item(60, 60, { fails: 0 }, { fails: 1 }))).toBe("missed");
    expect(classify(item(60, 60))).toBe("held");
  });
  it("summarises hit rate, streak, gain and e1RM; skips errors", () => {
    const s = summarize([
      rec("2", "2026-12-03", [item(62.5, 65)]),
      rec("1", "2026-12-01", [item(60, 62.5)]),
      rec("3", "2026-12-05", [item(65, 65, { fails: 0 }, { fails: 1 })]),
      rec("4", "2026-12-06", [item(65, 70)], "error"),
    ]);
    const ex = s.exercises[0];
    expect(ex.total).toBe(3);
    expect(ex.hits).toBe(2);
    expect(ex.streak).toBe(0);
    expect(ex.startKg).toBe(60);
    expect(ex.currentKg).toBe(65);
    expect(ex.bestE1rmKg).toBeGreaterThan(65);
    expect(s.progressing).toBe(1);
  });
  it("more reps at the same weight counts as a hit", () => {
    const a = item(60, 60); a.done = [{ weight_kg: 60, reps: 9 }];
    const b = item(60, 60); b.done = [{ weight_kg: 60, reps: 10 }];
    const s = summarize([rec("1", "2026-12-01", [a]), rec("2", "2026-12-03", [b])]);
    expect(s.exercises[0].sessions.map((x) => x.outcome)).toEqual(["held", "reps"]);
    expect(s.exercises[0].hits).toBe(1);
  });
  it("undone change leaves the current target at before", () => {
    const s = summarize([rec("1", "2026-12-01", [item(60, 62.5)], "undone")]);
    expect(s.exercises[0].currentKg).toBe(60);
  });
  it("demo data runs through the real engine", () => {
    const s = summarize(demoChanges());
    expect(s.exercises).toHaveLength(4);
    expect(s.hits).toBeGreaterThan(5);
    expect(s.exercises.some((e) => e.sessions.some((x) => x.outcome === "deload" || x.outcome === "missed"))).toBe(true);
  });
});
