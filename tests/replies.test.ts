import { describe, expect, it } from "vitest";
import { loadText, perSide, usesStandardBar } from "../lib/loading";
import { readReply, replyFor, typedNotes } from "../lib/replies";
import { progress } from "../lib/rules/engine";
import type { RuleConfig, RuleState } from "../lib/types";

describe("reading replies typed in Hevy", () => {
  it.each([
    ["hurt", "hurt"], ["shoulder hurts a bit", "hurt"], ["Some pain on rep 3", "hurt"], ["tweaked my back", "hurt"],
    ["too heavy", "heavy"], ["Way TOO HEAVY today", "heavy"],
    ["too easy", "easy"], ["felt really easy", "easy"], ["easy", "easy"], ["Easy!", "easy"], ["was so light", "easy"],
    ["slept badly", "offday"], ["no sleep", "offday"], ["sick", "offday"], ["ran out of time", "offday"], ["no time today", "offday"],
    ["deload", "deload"], ["hold", "hold"], ["Same weight", "hold"], ["keep the weight.", "hold"],
    ["too easy but shoulder hurt", "hurt"], ["too heavy, slept badly", "heavy"],
  ])("%s -> %s", (text, want) => expect(readReply(text)).toBe(want));

  it.each([
    "no pain", "didn't hurt", "didnt hurt this time", "not too heavy", "wasn't too easy", "pain free", "pain-free today", "painfully slow tempo", "no longer hurts",
    "Elbows tucked", "hold for 2 seconds at the top", "keep elbows in", "heavy", "take it easy on the way down", "seat 4, pin 7", "I'll do more next time", "stay tight", "",
  ])("ignores: %s", (text) => expect(readReply(text)).toBeNull());

  const done = (...notes: string[]) => ({ exercise_template_id: "X", sets: [], pinned_notes: notes.map((content) => ({ content })) });
  it("only reads what's new, never the routine's own notes or NextSet's", () => {
    const known = ["Keep it pain free or stop if it hurts", "Elbows tucked"];
    expect(typedNotes(done(...known, "NextSet: Did 8, 8, 7 at 60 kg. You said it hurt."), known)).toEqual([]);
    expect(typedNotes(done(...known, "too heavy"), known)).toEqual(["too heavy"]);
    // Typed onto the end of NextSet's own note: only the new part counts, not words NextSet wrote.
    const ours = ["NextSet: Did 8, 8, 7. Type “deload” here to drop back."];
    expect(typedNotes(done(...known, ours[0] + " too heavy"), known, ours)).toEqual(["too heavy"]);
    expect(typedNotes(done(...known, ours[0]), known, ours)).toEqual([]);
    expect(replyFor(done(...known, ours[0]), known, {}, ours)).toBeNull();
    expect(typedNotes(done("Elbows tucked, too heavy"), known)).toEqual([", too heavy"]);
    expect(typedNotes(done("Elbows tucked\ntoo heavy"), known)).toEqual(["too heavy"]);
    expect(replyFor(done(...known), known, {})).toBeNull();
  });
  it("takes an off day, and nothing else, from the workout's description", () => {
    expect(replyFor(done(), [], { description: "Slept badly, rushed session" })).toBe("offday");
    expect(replyFor(done(), [], { description: "knee hurt on the bike there" })).toBeNull();
    expect(replyFor(done("too easy"), [], { description: "slept badly" })).toBe("easy");
  });
  it("still reads the older single notes field", () => {
    expect(replyFor({ exercise_template_id: "X", sets: [], notes: "Elbows tucked\ntoo heavy" }, ["Elbows tucked"], {})).toBe("heavy");
  });
});

describe("what NextSet does with a reply", () => {
  const rule: RuleConfig = { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 };
  const ex = { exercise_template_id: "X", sets: [1, 2, 3].map(() => ({ type: "normal", weight_kg: 60, reps: null, rep_range: { start: 8, end: 12 } })) };
  const go = (reps: number[], reply: Parameters<typeof progress>[5], state: RuleState = {}, r = rule) => progress(ex, { exercise_template_id: "X", sets: reps.map((n) => ({ type: "normal", weight_kg: 60, reps: n })) }, r, state, "kg", reply);
  const kg = (r: ReturnType<typeof go>) => r.sets[0].weight_kg;

  it("hurt: never goes up, never counts a miss, even after a perfect session", () => {
    const r = go([12, 12, 12], "hurt", { fails: 1, lastReps: 30, lastKg: 60 });
    expect(kg(r)).toBe(60);
    expect(r.state).toEqual({ fails: 1, lastReps: 30, lastKg: 60 });
    expect(r.reason).toMatch(/You said it hurt/);
    expect(go([5, 4, 3], "hurt", { fails: 1 }).state.fails).toBe(1); // would have been a deload
  });
  it("rough day: no miss, but a good session still counts", () => {
    expect(go([6, 5, 5], "offday", { fails: 1 }).state.fails).toBe(1);
    expect(kg(go([6, 5, 5], "offday", { fails: 1 }))).toBe(60);
    expect(kg(go([12, 12, 12], "offday"))).toBe(62.5);
  });
  it("too heavy: one step down, unless it was already coming down further", () => {
    expect(kg(go([9, 8, 8], "heavy"))).toBe(57.5);
    expect(kg(go([6, 5, 5], "heavy", { fails: 1 }))).toBe(55); // the 10% deload stands
  });
  it("too easy: early when in range, two steps after a full session, never past a set that fell short", () => {
    expect(kg(go([11, 10, 10], "easy"))).toBe(62.5);
    expect(kg(go([12, 12, 12], "easy"))).toBe(65);
    const short = go([12, 12, 7], "easy");
    expect(kg(short)).toBe(60);
    expect(short.reason).toMatch(/not every set got there/);
  });
  it("deload and hold do what they say", () => {
    expect(kg(go([12, 12, 12], "deload"))).toBe(55);
    expect(kg(go([12, 12, 12], "hold"))).toBe(60);
  });
  it("no reply behaves exactly as before", () => {
    for (const reps of [[12, 12, 12], [10, 9, 9], [6, 5, 5]]) expect(go(reps, null)).toEqual(progress(ex, { exercise_template_id: "X", sets: reps.map((n) => ({ type: "normal", weight_kg: 60, reps: n })) }, rule, {}, "kg"));
  });
});

describe("which plates to load", () => {
  it("works out each side", () => {
    expect(perSide(62.5, "kg")).toEqual([20, 1.25]);
    expect(loadText(142.5, "kg")).toBe("25 + 25 + 10 + 1.25 a side");
    expect(loadText(20, "kg")).toBe("just the bar");
    expect(loadText(225 * 0.45359237, "lb")).toBe("45 + 45 a side");
    expect(loadText(62.5, "kg", 15)).toBe("20 + 2.5 + 1.25 a side");
    expect(loadText(60, "kg", 15)).toBe("20 + 2.5 a side");
  });
  it("stays quiet when it can't be sure", () => {
    expect(loadText(17.5, "kg")).toBeNull(); // lighter than the bar
    expect(loadText(61, "kg")).toBeNull(); // no 0.5 kg plates
    expect(usesStandardBar("barbell", "Bench Press (Barbell)")).toBe(true);
    for (const t of ["EZ Bar Curl", "Deadlift (Trap Bar)", "Squat (Smith Machine)", "Hex Bar Row"]) expect(usesStandardBar("barbell", t)).toBe(false);
    expect(usesStandardBar("machine", "Leg Press")).toBe(false);
  });
  it("every loadable weight adds back up", () => {
    for (let kg = 20; kg <= 300; kg += 2.5) expect(20 + 2 * perSide(kg, "kg")!.reduce((a, b) => a + b, 0)).toBeCloseTo(kg);
  });
});
