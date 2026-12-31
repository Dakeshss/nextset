import { e1rm } from "./rules/stall";
import type { ChangeItem, ChangeRecord } from "./store";
import type { RoutineSet, RuleKind, Units } from "./types";
import { fmt } from "./units";

export type Outcome = "hit" | "reps" | "held" | "missed" | "deload" | "break";

/** Outcomes that count as hitting your NextSet. */
export const SUCCESS: Outcome[] = ["hit", "reps"];

export interface SessionPoint {
  changeId: string;
  date: string;
  workoutTitle: string;
  routineTitle: string;
  outcome: Outcome;
  beforeKg: number | null;
  afterKg: number | null;
  before: RoutineSet[];
  after: RoutineSet[];
  done?: ChangeItem["done"];
  e1rmKg: number | null;
  reason: string;
  stall?: string;
  undone: boolean;
  /** The weight this side earned while waiting for the other side. */
  earnedKg?: number;
}

export interface ExerciseProgress {
  key: string;
  side?: "left" | "right";
  templateId: string;
  title: string;
  ruleKind: RuleKind;
  sessions: SessionPoint[]; // oldest first
  hits: number;
  total: number;
  hitRate: number; // 0..1
  streak: number; // consecutive hits ending with the latest session
  startKg: number | null;
  currentKg: number | null;
  current: RoutineSet[];
  bestE1rmKg: number | null;
  lastStall?: string;
  lastDate: string;
}

export interface ProgressSummary {
  workouts: number;
  sessions: number;
  hits: number;
  hitRate: number;
  progressing: number; // exercises whose target went up overall
  exercises: ExerciseProgress[];
  pairs: SidePair[];
}

export interface SidePair {
  templateId: string;
  title: string;
  left: ExerciseProgress;
  right: ExerciseProgress;
  /** Latest estimated 1RM (or target weight if no logged sets yet) per side. */
  leftKg: number | null;
  rightKg: number | null;
  /** How much weaker the weaker side is, 0..1. */
  gap: number;
  weaker?: "left" | "right";
  /** Both sides' estimated 1RM each time they were trained together, oldest first. */
  trend: Array<{ date: string; leftKg: number; rightKg: number; gap: number }>;
  /** Gap now against the first time: negative means it's closing. */
  gapChange: number | null;
  /** What NextSet is doing about the gap, in a sentence. */
  plan: string;
}

/** Change in the gap (as a fraction) that's worth calling a change. */
export const GAP_NOISE = 0.01;

const other = (s: "left" | "right") => (s === "left" ? "right" : "left");

function pairPlan(left: ExerciseProgress, right: ExerciseProgress, weaker: "left" | "right" | undefined, units: Units): string {
  const by = { left, right };
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  for (const side of ["left", "right"] as const) {
    const s = by[side].sessions.filter((x) => x.outcome !== "break").at(-1);
    if (s?.earnedKg && !s.undone) return `Your ${side} side has earned ${fmt(s.earnedKg, units)}. NextSet is holding it at ${fmt(by[side].currentKg, units)} until your ${other(side)} side gets there too.`;
  }
  const l = left.currentKg, r = right.currentKg;
  if (l == null || r == null) return "";
  if (Math.abs(l - r) > EPS) return `${cap(l < r ? "left" : "right")} is on ${fmt(Math.min(l, r), units)} and ${l < r ? "right" : "left"} is on ${fmt(Math.max(l, r), units)}. Each side moves up on its own reps.`;
  if (!weaker) return `Both sides are on ${fmt(l, units)} and level.`;
  const ex = by[weaker];
  const top = ex.ruleKind === "double" ? ex.current.filter(isWorking)[0]?.rep_range?.end : null;
  const did = ex.sessions.filter((x) => x.done?.length).at(-1)?.done?.map((d) => d.reps).join(", ");
  return `Both sides stay on ${fmt(l, units)} until your ${weaker} is ready to move up${top ? `: every set at ${top} reps${did ? ` (last time ${did})` : ""}` : ""}.`;
}

function latestStrength(ex: ExerciseProgress): number | null {
  for (let i = ex.sessions.length - 1; i >= 0; i--) if (ex.sessions[i].e1rmKg != null) return ex.sessions[i].e1rmKg;
  return ex.currentKg;
}

const EPS = 0.01;
const isWorking = (s: { type?: string }) => !s.type || s.type === "normal" || s.type === "failure";

/** The heaviest working set's weight, which is the number lifters track. */
export function topKg(sets: RoutineSet[]): number | null {
  const ws = sets.filter(isWorking).map((s) => s.weight_kg).filter((w): w is number => w != null && w > 0);
  return ws.length ? Math.max(...ws) : null;
}

export function classify(item: ChangeItem): Outcome {
  const b = topKg(item.before);
  const a = topKg(item.after);
  if (b != null && a != null) {
    if (a > b + EPS) return "hit";
    if (a < b - EPS) return "deload";
  }
  const failsUp = (item.nextState.fails ?? 0) > (item.prevState.fails ?? 0);
  const stageUp = (item.nextState.stage ?? 0) > (item.prevState.stage ?? 0);
  return failsUp || stageUp ? "missed" : "held";
}

function bestE1rm(done: ChangeItem["done"]): number | null {
  if (!done?.length) return null;
  const vals = done.filter((d) => d.weight_kg && d.reps).map((d) => e1rm(d.weight_kg!, d.reps!));
  return vals.length ? Math.max(...vals) : null;
}

/** Turn the change history into per-exercise progress. Pure, so it is unit-tested. */
export function summarize(changes: ChangeRecord[], units: Units = "kg"): ProgressSummary {
  // A session that was redone is counted once, by its newest run.
  const usable = changes.filter((c) => c.status !== "error" && c.error !== "redone" && !(c.kind && c.status !== "applied")).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const byExercise = new Map<string, ExerciseProgress>();
  for (const c of usable) {
    for (const item of c.items) {
      if (item.ruleKind === "hold" && !item.changed) continue;
      if (topKg(item.before) == null && topKg(item.after) == null) continue; // timed or bodyweight
      const key = `${item.templateId}:${item.side ?? ""}`;
      let ex = byExercise.get(key);
      if (c.kind === "range") {
        if (ex) ex.current = item.after; // same weight, new reps to aim for
        continue;
      }
      if (c.kind) {
        // Not a session: it moves the target, but isn't a hit or a miss.
        if (!ex) continue;
        ex.sessions.push({ changeId: c.id, date: c.trainedAt ?? c.createdAt, workoutTitle: c.workoutTitle, routineTitle: c.routineTitle, outcome: "break", beforeKg: topKg(item.before), afterKg: topKg(item.after), before: item.before, after: item.after, e1rmKg: null, reason: item.reason, undone: false });
        ex.current = item.after;
        ex.currentKg = topKg(ex.current);
        continue;
      }
      if (!ex) {
        ex = { key, side: item.side, templateId: item.templateId, title: item.title, ruleKind: item.ruleKind, sessions: [], hits: 0, total: 0, hitRate: 0, streak: 0, startKg: topKg(item.before), currentKg: null, current: [], bestE1rmKg: null, lastDate: c.createdAt };
        byExercise.set(key, ex);
      }
      let outcome = classify(item);
      if (item.heldForSide) outcome = "hit"; // earned the jump; waiting for the other side
      // Same weight but more total reps than last time is progress too (double progression).
      const prev = ex.sessions.filter((x) => x.outcome !== "break").at(-1);
      if ((outcome === "held" || outcome === "missed") && prev?.done?.length && item.done?.length) {
        const w = item.done[0].weight_kg;
        const sameWeight = prev.done.every((d) => d.weight_kg === w) && item.done.every((d) => d.weight_kg === w);
        const reps = (xs: NonNullable<ChangeItem["done"]>) => xs.reduce((n, d) => n + (d.reps ?? 0), 0);
        if (sameWeight && reps(item.done) > reps(prev.done)) outcome = "reps";
      }
      const point: SessionPoint = {
        changeId: c.id,
        date: c.trainedAt ?? c.createdAt,
        workoutTitle: c.workoutTitle,
        routineTitle: c.routineTitle,
        outcome,
        beforeKg: topKg(item.before),
        afterKg: topKg(item.after),
        before: item.before,
        after: item.after,
        done: item.done,
        e1rmKg: bestE1rm(item.done),
        reason: item.reason,
        stall: item.stall,
        undone: c.status === "undone",
        earnedKg: item.heldForSide ? item.earnedKg : undefined,
      };
      ex.sessions.push(point);
      ex.title = item.title;
      ex.ruleKind = item.ruleKind;
      ex.lastDate = c.createdAt;
      // An undone or skipped change leaves the routine where it was.
      const applied = c.status === "applied" || c.status === "nochange";
      ex.current = applied ? item.after : item.before;
      ex.currentKg = topKg(ex.current);
      if (item.stall && c.status !== "undone") ex.lastStall = item.stall;
      else if (outcome === "hit") ex.lastStall = undefined;
    }
  }
  const exercises = [...byExercise.values()].map((ex) => {
    const trained = ex.sessions.filter((s) => s.outcome !== "break");
    ex.total = trained.length;
    ex.hits = trained.filter((s) => SUCCESS.includes(s.outcome)).length;
    ex.hitRate = ex.total ? ex.hits / ex.total : 0;
    let streak = 0;
    for (let i = trained.length - 1; i >= 0 && SUCCESS.includes(trained[i].outcome); i--) streak++;
    ex.streak = streak;
    const e = ex.sessions.map((s) => s.e1rmKg).filter((v): v is number => v != null);
    ex.bestE1rmKg = e.length ? Math.max(...e) : null;
    return ex;
  });
  exercises.sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.title.localeCompare(b.title));
  const pairs: SidePair[] = [];
  for (const l of exercises.filter((e) => e.side === "left")) {
    const r = exercises.find((e) => e.side === "right" && e.templateId === l.templateId);
    if (!r) continue;
    const leftKg = latestStrength(l), rightKg = latestStrength(r);
    const hi = Math.max(leftKg ?? 0, rightKg ?? 0);
    const gap = leftKg != null && rightKg != null && hi > 0 ? Math.abs(leftKg - rightKg) / hi : 0;
    const weaker = gap < 0.005 ? undefined : (leftKg ?? 0) < (rightKg ?? 0) ? ("left" as const) : ("right" as const);
    const rightBy = new Map(r.sessions.map((s) => [s.changeId, s]));
    const trend = l.sessions.flatMap((s) => {
      const o = rightBy.get(s.changeId);
      if (s.e1rmKg == null || o?.e1rmKg == null) return [];
      return [{ date: s.date, leftKg: s.e1rmKg, rightKg: o.e1rmKg, gap: Math.abs(s.e1rmKg - o.e1rmKg) / Math.max(s.e1rmKg, o.e1rmKg) }];
    });
    pairs.push({ templateId: l.templateId, title: l.title, left: l, right: r, leftKg, rightKg, gap, weaker, trend, gapChange: trend.length > 1 ? trend.at(-1)!.gap - trend[0].gap : null, plan: pairPlan(l, r, weaker, units) });
  }
  const sessions = exercises.reduce((n, e) => n + e.total, 0);
  const hits = exercises.reduce((n, e) => n + e.hits, 0);
  return {
    workouts: new Set(usable.filter((c) => !c.kind).map((c) => c.workoutId)).size,
    sessions,
    hits,
    hitRate: sessions ? hits / sessions : 0,
    progressing: exercises.filter((e) => e.startKg != null && e.currentKg != null && e.currentKg > e.startKg + EPS).length,
    exercises,
    pairs,
  };
}
