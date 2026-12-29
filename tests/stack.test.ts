import { describe, expect, it } from "vitest";
import { expandWeights, findStacks, mergeLooks, nextWeight, parseWeight, pickStack, type Read } from "../lib/stack";

const at = (text: string, row: number, x = 100, conf = 0.9): Read => ({ text, conf, x, y: 50 + row * 30, w: 50, h: 18 });
const only = (r: Read[], u: "kg" | "lb" = "kg") => pickStack(findStacks(r), u);
const seq = (a: number, step: number, n: number) => Array.from({ length: n }, (_, i) => a + i * step);

describe("reading one label", () => {
  it("knows weights, units and usual misreads", () => {
    expect(parseWeight("65KG")).toEqual({ values: [65], unit: "kg" });
    expect(parseWeight("143L8")).toEqual({ values: [143], unit: "lb" });
    expect(parseWeight("G0KG")).toEqual({ values: [60], unit: "kg" });
    expect(parseWeight("42.")).toEqual({ values: [42.5, 42], unit: null });
    expect(parseWeight("17.5")).toEqual({ values: [17.5], unit: null });
    for (const t of ["", "GOFIT", "LB", ".5", "KG", "B", "9999"]) expect(parseWeight(t)).toBeNull();
  });
});

describe("finding the pattern", () => {
  it("fills in plates hidden behind the pin and drops misreads", () => {
    const s = only([at("5", 0), at("12", 1), at("19", 2), at("31", 3), at("40", 5), at("47", 6), at("54", 7)])!;
    expect(s.weights).toEqual([5, 12, 19, 26, 33, 40, 47, 54]);
    expect(s.read).toEqual([5, 12, 19, 40, 47, 54]);
  });
  it("picks the lifter's unit when kg and lb are side by side", () => {
    const kg = seq(5, 5, 12).map((v, i) => at(`${v}KG`, i, 200));
    const lb = seq(11, 11, 12).map((v, i) => at(`${v}LB`, i, 100));
    expect(only([...kg, ...lb])!.weights).toEqual(seq(5, 5, 12));
    expect(only([...kg, ...lb], "lb")!.weights).toEqual(seq(11, 11, 12));
    const bare = [...kg, ...lb].map((r) => ({ ...r, text: r.text.replace(/\D/g, "") }));
    expect(only(bare)!.weights).toEqual(seq(5, 5, 12));
    expect(only(bare, "lb")!.weights).toEqual(seq(11, 11, 12));
  });
  it("splits two labels read as one word", () => {
    const r = [...seq(80, 5, 4).map((v, i) => at(`${v}KG`, i, 200)), ...seq(176, 11, 4).map((v, i) => at(`${v}LB`, i, 100)), { text: "220LB100KG", conf: 0.8, x: 150, y: 50 + 4 * 30, w: 150, h: 18 }];
    expect(only(r)!.weights).toEqual([80, 85, 90, 95, 100]);
  });
  it("handles stacks whose steps get bigger", () => {
    const w = [5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80];
    expect(only(w.map((v, i) => at(String(v), i)))!.weights).toEqual(w);
  });
  it("handles pound plates labelled in kg", () => {
    const w = [5, 9, 14, 18, 23, 27, 32, 36, 41, 45];
    expect(only(w.filter((v) => v !== 23).map((v) => at(String(v), w.indexOf(v))))!.weights).toEqual(w);
  });
  it("copes with plates looking closer together lower down", () => {
    let y = 0;
    const r = seq(2.5, 5, 18).map((v, i) => ({ ...at(String(v), 0), y: (y += 40 - i * 0.9), h: 16 }));
    expect(only(r.filter((_, i) => i % 4 !== 2))!.weights).toEqual(seq(2.5, 5, 18));
  });
  it("counts a label it saw but couldn't read at the end of the stack", () => {
    const r = seq(10, 5, 6).map((v, i) => at(String(v), i + 1));
    expect(pickStack(findStacks(r, [...r, at("?", 0)]), "kg")!.weights[0]).toBe(5);
  });
  it("says no rather than guess", () => {
    expect(only([])).toBeNull();
    expect(only([at("5", 0), at("12", 1)])).toBeNull();
    expect(only([at("3", 0), at("88", 1), at("17", 2), at("4", 3)])).toBeNull();
    // The seat-height dial, not a stack: numbers side by side.
    expect(only([1, 2, 3, 4, 5].map((v) => ({ ...at(String(v), 0), x: v * 40 })))).toBeNull();
  });
});

describe("looking twice", () => {
  it("adds the ends a closer look missed", () => {
    const far = findStacks(seq(2.5, 5, 8).map((v, i) => at(String(v), i)));
    const near = findStacks(seq(22.5, 5, 10).map((v, i) => at(String(v), i + 4)));
    expect(mergeLooks(far, near)[0].weights).toEqual(seq(2.5, 5, 14));
  });
  it("offers the next plate at either end", () => {
    expect(nextWeight([10, 15, 20], "lighter")).toBe(5);
    expect(nextWeight([5, 10, 20], "heavier")).toBe(30);
    expect(nextWeight([5, 10, 15], "lighter")).toBeNull();
  });
});

describe("typing a pattern", () => {
  it("writes the list out", () => {
    expect(expandWeights("5, 12, 19 ... 40")).toBe("5, 12, 19, 26, 33, 40");
    expect(expandWeights("5, 10, … 25")).toBe("5, 10, 15, 20, 25");
    expect(expandWeights("2.5 to 12.5 by 2.5")).toBe("2.5, 5, 7.5, 10, 12.5");
    expect(expandWeights("45, 52, 59, 66")).toBe("45, 52, 59, 66");
    expect(expandWeights("")).toBe("");
  });
});
