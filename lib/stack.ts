/**
 * Turns the numbers read off a photo of a weight stack into the list of weights
 * that machine has. Stacks are regular (5, 12, 19, 26...), so a handful of good
 * reads is enough: the pattern throws out misreads and fills in plates hidden
 * behind the pin or its cord.
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Read extends Box {
  text: string;
  conf: number;
}
export type StackUnit = "kg" | "lb";
export interface Stack {
  weights: number[];
  unit: StackUnit | null;
  /** Weights actually seen in the photo. The rest were filled in from the pattern. */
  read: number[];
  /** Where the numbers sit, for zooming in and for showing the lifter. */
  area: { x0: number; y0: number; x1: number; y1: number };
  /** Reads that agree with the pattern, weighted by how sure the reader was. */
  score: number;
}

interface Num extends Box {
  /** What it might say: a cut-off "42." is 42 or 42.5. */
  values: number[];
  unit: StackUnit | null;
  conf: number;
}

const LOOKALIKE: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", S: "5", G: "6", B: "8", Z: "2", T: "7", A: "4" };

/** "65KG", "143L8" (a misread LB), "G0KG", "42.": the weight and its unit. Null when it isn't a weight. */
export function parseWeight(text: string): { values: number[]; unit: StackUnit | null } | null {
  const m = /^[^0-9A-Z.]*([0-9OQDISGBZTA.,]{1,6}?)\s*(?:(KGS?|[K6S][G0OCRHKX6]R?|K|L[A-Z0-9]{0,2})[.,]*)?[^0-9A-Z.,]*$/.exec(text.toUpperCase());
  if (!m || !/\d/.test(m[1])) return null;
  const digits = m[1].replace(/[A-Z]/g, (c) => LOOKALIKE[c]).replace(",", ".");
  const cut = digits.endsWith(".");
  const v = Number(digits);
  if (digits.startsWith(".") || !Number.isFinite(v) || v < 1 || v > 500) return null;
  return { values: cut ? [v + 0.5, v] : [v], unit: m[2] ? (m[2][0] === "L" ? "lb" : "kg") : null };
}

function toNums(reads: Read[]): Num[] {
  return reads.flatMap((r) => {
    // "220LB100KG" read as one word is two numbers side by side.
    const parts = r.text.toUpperCase().split(/(?<=\d(?:KG|LB|L8|K))(?=\d)/);
    const total = parts.join("").length || 1;
    let at = 0;
    return parts.flatMap((t): Num[] => {
      const w = (r.w * t.length) / total;
      const x = r.x - r.w / 2 + at + w / 2;
      at += w;
      const p = parseWeight(t);
      return p ? [{ x, y: r.y, w, h: r.h, conf: r.conf, ...p }] : [];
    });
  });
}

// Steps real stacks use. The odd ones are 5, 7.5, 10, 15 and 20 lb plates labelled in kg.
const STEPS = [...Array.from({ length: 50 }, (_, i) => (i + 1) / 2), 30, 35, 40, 45, 50];
const POUND_STEPS = [2.268, 3.402, 4.536, 6.804, 9.072];

interface Line {
  step: number;
  /** Weight at row 0, the first inlier's row. */
  base: number;
  /** Row number for a height in the photo. */
  row: (y: number) => number;
  /** Middle of the column at a height in the photo. */
  mid: (y: number) => number;
  hits: Array<{ num: Num; n: number; v: number }>;
  score: number;
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/** A photo can squeeze the far end of a stack, but not to half the size. */
function steady(row: (y: number) => number, y0: number, y1: number, h: number): boolean {
  const a = row(y0 + h) - row(y0), b = row(y1) - row(y1 - h);
  return a > 0 && b > 0 && a / b > 0.62 && a / b < 1.6;
}

/** Least squares row = a + b*y + c*y² (c only with 5 or more points): plates further away look closer together. */
function fitRows(p: Array<{ y: number; n: number }>, straight = false): (y: number) => number {
  const my = p.reduce((s, q) => s + q.y, 0) / p.length;
  const sy = Math.max(1, ...p.map((q) => Math.abs(q.y - my)));
  const deg = p.length >= 5 && !straight ? 3 : 2;
  const A = Array.from({ length: deg }, () => new Array<number>(deg + 1).fill(0));
  for (const q of p) {
    const t = (q.y - my) / sy;
    const f = [1, t, t * t];
    for (let i = 0; i < deg; i++) {
      for (let j = 0; j < deg; j++) A[i][j] += f[i] * f[j];
      A[i][deg] += f[i] * q.n;
    }
  }
  for (let i = 0; i < deg; i++) {
    let k = i;
    for (let r = i + 1; r < deg; r++) if (Math.abs(A[r][i]) > Math.abs(A[k][i])) k = r;
    [A[i], A[k]] = [A[k], A[i]];
    if (Math.abs(A[i][i]) < 1e-9) return () => NaN;
    for (let r = 0; r < deg; r++) if (r !== i) for (let c = deg, m = A[r][i] / A[i][i]; c >= i; c--) A[r][c] -= m * A[i][c];
  }
  const c = A.map((r, i) => r[deg] / r[i]);
  return (y) => {
    const t = (y - my) / sy;
    return c[0] + c[1] * t + (c[2] ?? 0) * t * t;
  };
}

function gather(nums: Num[], unit: StackUnit | null, step: number, base: number, row: Line["row"], mid: Line["mid"], slack: (y: number) => number): Line["hits"] {
  const pound = POUND_STEPS.includes(step);
  const best = new Map<number, { num: Num; n: number; v: number; off: number }>();
  for (const num of nums) {
    if (unit && num.unit && num.unit !== unit) continue;
    if (Math.abs(num.x - mid(num.y)) > Math.max(num.w * 0.6, num.h * 0.9)) continue;
    const p = row(num.y);
    for (const v of num.values) {
      const n = Math.round((v - base) / step);
      const want = base + n * step;
      if (!near(v, want, pound ? 0.55 : 0.01)) continue;
      const off = Math.abs(n - p);
      if (off > slack(num.y)) continue;
      const had = best.get(n);
      if (!had || off / (0.2 + num.conf) < had.off / (0.2 + had.num.conf)) best.set(n, { num, n, v, off });
      break;
    }
  }
  return [...best.values()].sort((a, b) => a.n - b.n);
}

const worth = (hits: Line["hits"]) => hits.reduce((s, h) => s + 0.4 + 0.6 * h.num.conf, 0);

/** A pattern that needs lots of plates nobody can see is probably two patterns. */
const holes = (hits: Line["hits"]) => 0.08 * (hits.at(-1)!.n - hits[0].n + 1 - hits.length);

function bestLine(nums: Num[]): Line | null {
  let best: Line | null = null;
  for (const a of nums) {
    for (const b of nums) {
      if (b.y - a.y < Math.max(a.h, b.h) * 0.8 || (a.unit && b.unit && a.unit !== b.unit)) continue;
      const slope = (b.x - a.x) / (b.y - a.y);
      if (Math.abs(slope) > 0.7) continue;
      const mid = (y: number) => a.x + slope * (y - a.y);
      for (const va of a.values) {
        for (const vb of b.values) {
          if (vb <= va) continue;
          for (const step of [...STEPS, ...POUND_STEPS]) {
            const pound = POUND_STEPS.includes(step);
            const k = Math.round((vb - va) / step);
            if (k < 1 || k > 24 || !near((vb - va) / step, k, pound ? 0.12 : 0.001)) continue;
            const gap = (b.y - a.y) / k;
            if (gap < Math.min(a.h, b.h) * 0.75) continue; // plates can't sit closer than their own labels
            const row = (y: number) => (y - a.y) / gap;
            const slack = (y: number) => 0.3 + 0.07 * Math.max(0, -row(y), row(y) - k);
            const hits = gather(nums, a.unit ?? b.unit, step, va, row, mid, slack);
            // Equal support: the bigger step is the honest one. Odd pound steps have to earn it.
            if (hits.length < 3) continue;
            const score = worth(hits) - holes(hits) + Math.min(step, 25) * 0.004 - (pound ? 1.2 : 0);
            if (!best || score > best.score) best = { step, base: va, row, mid, hits, score };
          }
        }
      }
    }
  }
  if (!best) return null;
  for (let i = 0; i < 2; i++) {
    const pts = best.hits.map((h) => ({ y: h.num.y, n: h.n }));
    let row = fitRows(pts);
    if (!steady(row, pts[0].y, pts.at(-1)!.y, best.hits[0].num.h)) row = fitRows(pts, true);
    const sorted = best.hits;
    const col = fitRows(sorted.map((h) => ({ y: h.num.y, n: h.num.x })));
    const units = best.hits.map((h) => h.num.unit).filter(Boolean);
    const hits = gather(nums, (units[0] as StackUnit) ?? null, best.step, best.base, row, col, () => 0.25);
    if (hits.length < 3 || worth(hits) - holes(hits) < worth(best.hits) - holes(best.hits)) break;
    best = { ...best, row, mid: col, hits, score: worth(hits) - holes(hits) + Math.min(best.step, 25) * 0.004 - (POUND_STEPS.includes(best.step) ? 1.2 : 0) };
  }
  return best;
}

const tidy = (v: number) => Math.round(v * 100) / 100;

function toStack(line: Line, boxes: Box[], beside: Line[]): Stack | null {
  const pound = POUND_STEPS.includes(line.step);
  let lo = line.hits[0].n;
  let hi = line.hits.at(-1)!.n;
  if (line.hits.length / (hi - lo + 1) < 0.34) return null;
  // Labels it could see but not read as a weight, just past either end, are plates too.
  const mids = (k: "w" | "h") => line.hits.map((h) => h.num[k]).sort((a, b) => a - b)[line.hits.length >> 1];
  const [lw, lh] = [mids("w"), mids("h")];
  const alike = (a: number, b: number) => a > b * 0.6 && a < b * 1.5;
  const labelAt = (n: number) => boxes.some((b) => alike(b.w, lw) && alike(b.h, lh) && near(line.row(b.y), n, 0.25) && Math.abs(b.x - line.mid(b.y)) < b.h);
  const value = (n: number) => {
    const seen = line.hits.find((h) => h.n === n);
    if (seen) return seen.v;
    const v = line.base + n * line.step;
    return pound && line.hits.every((h) => Number.isInteger(h.v)) ? Math.round(v) : tidy(pound ? Math.round(v * 10) / 10 : v);
  };
  if (value(lo - 1) > 0 && labelAt(lo - 1)) lo--;
  if (labelAt(hi + 1)) hi++;
  // kg and lb labels share plates: a row read in one column is a row in the other.
  for (const o of beside) {
    const rows = o.hits.map((h) => line.row(h.num.y));
    const inside = rows.filter((r) => r > lo - 0.5 && r < hi + 0.5).map((r) => r - Math.round(r)).sort((a, b) => a - b);
    if (inside.length < 3 || inside.at(-1)! - inside[0] > 0.6) continue;
    const tilt = inside[inside.length >> 1]; // labels on one plate sit at different heights in a tilted photo
    for (const r of rows) {
      const n = Math.round(r - tilt);
      if (Math.abs(r - tilt - n) > 0.4) continue;
      if (n < lo && n >= lo - 6 && value(n) > 0) lo = n;
      if (n > hi && n <= hi + 6) hi = n;
    }
  }
  // Only fill a gap that has room for the missing plates. 30, 40, 50 on neighbouring plates is a 10 kg step, not a hidden 35.
  const pairs = line.hits.slice(1).map((h, i) => ({ from: line.hits[i].n, to: h.n, each: (h.num.y - line.hits[i].num.y) / (h.n - line.hits[i].n) }));
  const plate = pairs.filter((q) => q.to - q.from === 1).map((q) => q.each).sort((a, b) => a - b);
  const usual = plate[plate.length >> 1] ?? 0;
  const tight = pairs.filter((q) => q.each < usual * 0.62);
  const weights = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
    .filter((n) => !tight.some((q) => n > q.from && n < q.to))
    .map(value);
  const units = line.hits.map((h) => h.num.unit).filter(Boolean) as StackUnit[];
  const kg = units.filter((u) => u === "kg").length;
  const seen = line.hits.map((h) => h.num);
  return {
    weights,
    unit: units.length ? (kg * 2 >= units.length ? "kg" : "lb") : null,
    read: line.hits.map((h) => h.v),
    area: { x0: Math.min(...seen.map((n) => n.x - n.w / 2)), x1: Math.max(...seen.map((n) => n.x + n.w / 2)), y0: Math.min(...seen.map((n) => n.y - n.h / 2)), y1: Math.max(...seen.map((n) => n.y + n.h / 2)) },
    score: line.score,
  };
}

const union = (a: number[], b: number[]) => [...new Set([...a, ...b])].sort((x, y) => x - y);
const inOrder = (w: number[]) => w.every((v, i) => !i || v > w[i - 1]);
const stepOf = (w: number[]) => (w.length > 2 && w.every((v, i) => !i || near(v - w[i - 1], w[1] - w[0], 0.01)) ? w[1] - w[0] : null);

/** Are these the same stack, seen twice? Then this is all of it that either one saw. */
function sameStack(a: Stack, b: Stack): number[] | null {
  const step = stepOf(a.weights);
  if (!step || (a.unit && b.unit && a.unit !== b.unit) || !near(stepOf(b.weights) ?? 0, step, 0.01)) return null;
  const apart = (b.weights[0] - a.weights[0]) / step;
  if (!near(apart, Math.round(apart), 0.01)) return null;
  const lo = Math.min(a.weights[0], b.weights[0]), hi = Math.max(a.weights.at(-1)!, b.weights.at(-1)!);
  return Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, k) => tidy(lo + k * step));
}

const around = (a: Stack["area"], b: Stack["area"]) => ({ x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) });

/** Adds what a closer look saw to what's known already. */
export function mergeLooks(known: Stack[], closer: Stack[]): Stack[] {
  const out = closer.map((s) => ({ ...s }));
  for (const k of known) {
    const twin = out.find((s) => sameStack(s, k));
    if (twin) Object.assign(twin, { weights: sameStack(twin, k)!, read: union(twin.read, k.read), unit: twin.unit ?? k.unit, area: around(twin.area, k.area), score: Math.max(twin.score, k.score) });
    else out.push(k);
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Every column of weights in the photo, best first. Two columns are usually kg beside lb. */
export function findStacks(reads: Read[], boxes: Box[] = reads): Stack[] {
  let left = toNums(reads);
  const all = left;
  const blank = boxes.filter((b) => !all.some((n) => near(n.x, b.x, b.w / 2) && near(n.y, b.y, 2)));
  const out: Stack[] = [];
  const lines: Line[] = [];
  for (let i = 0; i < 4 && left.length >= 3; i++) {
    const line = bestLine(left);
    if (!line) break;
    left = left.filter((n) => !line.hits.some((h) => h.num === n));
    lines.push(line);
  }
  const across = (a: Line, b: Line) => {
    const y = a.hits[a.hits.length >> 1].num;
    return Math.abs(a.mid(y.y) - b.mid(y.y)) > y.h; // a column of its own, not more of the same one
  };
  for (const line of lines) {
    const s = toStack(line, blank, lines.filter((o) => o !== line && across(line, o)));
    if (!s) continue;
    // The same weights printed on both sides, or heavier plates further down with bigger steps.
    const twin = out.find((o) => o.unit === s.unit && sameStack(o, s));
    const chain = twin ? undefined : out.find((o) => o.unit === s.unit && Math.abs((o.area.x0 + o.area.x1) / 2 - (s.area.x0 + s.area.x1) / 2) < s.area.x1 - s.area.x0 && (o.area.y1 < s.area.y0 + 4 ? inOrder([...o.weights, ...s.weights]) : s.area.y1 < o.area.y0 + 4 && inOrder([...s.weights, ...o.weights])));
    const join = twin ?? chain;
    if (join) {
      join.weights = (twin && sameStack(twin, s)) ?? union(join.weights, s.weights);
      join.read = union(join.read, s.read);
      join.area = around(join.area, s.area);
      join.score += s.score;
    } else out.push(s);
  }
  // Two unlabelled columns where one is 2.2 times the other: kg beside lb.
  const bare = out.filter((s) => !s.unit);
  if (bare.length === 2) {
    const [a, b] = bare.map((s) => (s.weights.at(-1)! - s.weights[0]) / (s.weights.length - 1));
    const r = Math.max(a, b) / Math.min(a, b);
    if (r > 2 && r < 2.4) [bare[0].unit, bare[1].unit] = a < b ? ["kg", "lb"] : ["lb", "kg"];
  }
  return out.sort((a, b) => b.score - a.score);
}

/** The column in the lifter's own unit when there is one, otherwise the clearest. */
export function pickStack(stacks: Stack[], units: StackUnit): Stack | null {
  const strong = (s: Stack) => s.score > 0.35 * (stacks[0]?.score ?? 0);
  return stacks.find((s) => s.unit === units && strong(s)) ?? stacks.find((s) => !s.unit && strong(s)) ?? stacks[0] ?? null;
}

/** "5, 10, 15 ... 100" or "5-100 by 5": the list written out. Anything else is left as typed. */
export function expandWeights(text: string): string {
  const by = /^\s*(\d+(?:\.\d+)?)\s*(?:-|to|–)\s*(\d+(?:\.\d+)?)\s*(?:by|in|step|steps of|every)\s*(\d+(?:\.\d+)?)s?\s*$/i.exec(text);
  const dots = /^\s*((?:\d+(?:\.\d+)?[,\s]+){2,})(?:\.{2,}|…|to)[,\s]*(\d+(?:\.\d+)?)\s*$/.exec(text);
  let head: number[], step: number, end: number;
  if (by) [head, step, end] = [[Number(by[1])], Number(by[3]), Number(by[2])];
  else if (dots) {
    head = dots[1].split(/[,\s]+/).filter(Boolean).map(Number);
    step = tidy(head.at(-1)! - head.at(-2)!);
    end = Number(dots[2]);
  } else return text;
  if (!(step > 0) || (end - head.at(-1)!) / step > 60) return text;
  const all = [...head];
  while (all.at(-1)! + step <= end + 0.001) all.push(tidy(all.at(-1)! + step));
  return all.join(", ");
}

/** The next weight past the end of a list, for plates the photo missed. */
export function nextWeight(w: number[], end: "lighter" | "heavier"): number | null {
  if (w.length < 2) return null;
  const v = end === "lighter" ? w[0] - (w[1] - w[0]) : w.at(-1)! + (w.at(-1)! - w.at(-2)!);
  return v > 0 ? tidy(v) : null;
}
