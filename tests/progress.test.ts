import { describe, expect, it } from "vitest";
import { demoChanges } from "../lib/demo";
import { setsUpdated } from "../lib/edits";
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
    expect(s.exercises).toHaveLength(7);
    expect(s.hits).toBeGreaterThan(5);
    expect(s.exercises.some((e) => e.sessions.some((x) => x.outcome === "deload" || x.outcome === "missed"))).toBe(true);
  });
});

describe("left/right catch-up", () => {
  const side = (s: "left" | "right", reps: number, kg = 20, extra: Partial<ChangeItem> = {}): ChangeItem => ({ ...item(kg, kg), side: s, before: [{ type: "normal", weight_kg: kg, reps: null, rep_range: { start: 8, end: 12 } }], after: [{ type: "normal", weight_kg: kg, reps: null, rep_range: { start: 8, end: 12 } }], done: [{ weight_kg: kg, reps }], ...extra });

  it("tracks the gap session by session and says it's closing", () => {
    const s = summarize([rec("1", "2026-12-01", [side("left", 8), side("right", 12)]), rec("2", "2026-12-05", [side("left", 11), side("right", 12)])]);
    const p = s.pairs[0];
    expect(p.trend).toHaveLength(2);
    expect(p.weaker).toBe("left");
    expect(p.gapChange!).toBeLessThan(0);
    expect(p.plan).toBe("Both sides stay on 20 kg until your left is ready to move up: every set at 12 reps (last time 11).");
  });
  it("says when the stronger side is waiting", () => {
    const p = summarize([rec("1", "2026-12-01", [side("left", 9), side("right", 12, 20, { heldForSide: true, earnedKg: 22 })])]).pairs[0];
    expect(p.plan).toBe("Your right side has earned 22 kg. NextSet is holding it at 20 kg until your left side gets there too.");
    expect(p.gapChange).toBeNull();
  });
  it("uses the lifter's units", () => {
    const p = summarize([rec("1", "2026-12-01", [side("left", 9, 20.411657), side("right", 12, 20.411657, { heldForSide: true, earnedKg: 22.679619 })])], "lb").pairs[0];
    expect(p.plan).toMatch(/earned 50 lb.*holding it at 45 lb/);
  });
  it("demo has a pair with a real trend", () => {
    const p = summarize(demoChanges()).pairs[0];
    expect(p.trend.length).toBeGreaterThan(5);
    expect(p.plan).not.toBe("");
  });
});

describe("comebacks and redone sessions in the numbers", () => {
  it("a comeback moves the target but isn't a session, a hit or a miss", () => {
    const back = { ...rec("2", "2026-12-20", [item(62.5, 57.5)]), kind: "comeback" as const, workoutId: "break_x" };
    const s = summarize([rec("1", "2026-12-01", [item(60, 62.5)]), back]);
    const ex = s.exercises[0];
    expect([ex.total, ex.hits, ex.streak, s.workouts, s.sessions]).toEqual([1, 1, 1, 1, 1]);
    expect(ex.currentKg).toBe(57.5);
    expect(ex.sessions.map((x) => x.outcome)).toEqual(["hit", "break"]);
  });
  it("choosing a rep range isn't a session or a break", () => {
    const chose = { ...rec("2", "2026-12-20", [{ ...item(62.5, 62.5), changed: true, after: [{ type: "normal", weight_kg: 62.5, reps: 6, rep_range: { start: 6, end: 8 } }] }]), kind: "range" as const, workoutId: "range_x" };
    const s = summarize([rec("1", "2026-12-01", [item(60, 62.5)]), chose]);
    expect([s.exercises[0].total, s.workouts, s.sessions, s.exercises[0].currentKg]).toEqual([1, 1, 1, 62.5]);
    expect(s.exercises[0].sessions.map((x) => x.outcome)).toEqual(["hit"]);
  });
  it("counts a redone session once", () => {
    const s = summarize([{ ...rec("1", "2026-12-01", [item(60, 60)], "rejected"), error: "redone" }, rec("2", "2026-12-01T01:00", [item(60, 62.5)])]);
    expect(s.sessions).toBe(1);
  });
});

describe("sets updated for you", () => {
  it("counts sets really written, in the window, and nothing undone, skipped or waiting", () => {
    const three = item(60, 62.5);
    three.before = [{ type: "warmup", weight_kg: 40, reps: 8 }, ...[1, 2].map(() => ({ type: "normal", weight_kg: 60, reps: 8 }))];
    three.after = [{ type: "warmup", weight_kg: 40, reps: 8 }, ...[1, 2].map(() => ({ type: "normal", weight_kg: 62.5, reps: 8 }))];
    const all = [rec("1", "2026-12-01T00:00:00Z", [three]), rec("2", "2026-12-20T00:00:00Z", [three]), rec("3", "2026-12-21T00:00:00Z", [three], "undone"), rec("4", "2026-12-21T00:00:00Z", [three], "pending"), rec("5", "2026-12-21T00:00:00Z", [{ ...three, changed: false }], "nochange")];
    expect(setsUpdated(all)).toBe(4); // the unchanged warm-up isn't counted
    expect(setsUpdated(all, Date.parse("2026-12-10T00:00:00Z"))).toBe(2);
  });
});
