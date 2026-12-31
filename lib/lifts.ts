import { itemFills } from "./plate";
import { homeModel, setsLabel } from "./home";
import { loadText, usesStandardBar } from "./loading";
import type { Reply } from "./replies";
import { breakLength, breakPct, daysBetween } from "./rules/comeback";
import { ease, progress } from "./rules/engine";
import { isProgressable, STANDARD_RANGE } from "./rules/guess";
import { autoSides, evenOutSides, resolveSide, type Side } from "./sides";
import type { ChangeItem, ChangeRecord, RulesRecord, UserRecord } from "./store";
import type { RepGoal, RoutineExercise, RuleConfig, RuleState, Units, WorkoutExercise } from "./types";
import { defaultIncrement, toUnit } from "./units";

/**
 * My lifts: the next target for every exercise someone logs, whether or not the
 * workout came from a routine. Worked out fresh from the sets themselves each time,
 * so a workout edited or deleted in Hevy is simply counted again as it is now.
 */
export interface LoggedSet {
  kg: number | null;
  reps: number;
}
export interface LoggedLift {
  t: string;
  title: string;
  /** Working sets only. */
  sets: LoggedSet[];
  /** What they told NextSet in the exercise's note. */
  reply?: Reply;
  /** Fingerprint of a longer note, to tell a standing cue from something new. Never the note itself. */
  said?: string;
}
export interface LoggedWorkout {
  id: string;
  /** When it ended, in ms. */
  at: number;
  routineId?: string;
  lifts: LoggedLift[];
}
export interface LiftInfo {
  title?: string;
  type?: string;
  equipment?: string;
  muscle?: string;
}
export interface LiftGoal extends RepGoal {
  /** Set by the lifter for this lift. Otherwise it's how they were training it when NextSet first saw it. */
  own?: boolean;
  /** When it was chosen: misses against an older range don't count. */
  at?: number;
}
export interface LiftsRecord {
  v: 1;
  /** Newest first. */
  workouts: LoggedWorkout[];
  info: Record<string, LiftInfo>;
  goals: Record<string, LiftGoal>;
  /** Misses are only counted from here on: nobody was aiming for NextSet's targets before. */
  since: number;
}
export const WORKOUTS_KEPT = 60;

export interface MyLift {
  key: string;
  templateId: string;
  title: string;
  side?: Side;
  /** Next weight in the lifter's units, or null for bodyweight and other lifts without one. */
  to: number | null;
  sets: string;
  delta: number;
  load?: string;
  why: string;
  held?: boolean;
  fills: number[];
  lastAt: string;
  /** Set when the target is already filled in on a Hevy routine. */
  routine?: { id: string; title: string };
  goal?: RepGoal & { from: "own" | "default" | "habit" };
  /** Last few sessions, newest first. */
  past: Array<{ at: string; text: string }>;
}

type Session = { at: number; workout: LoggedWorkout; sets: LoggedSet[]; reply?: Reply };
type Lifter = Pick<UserRecord, "units" | "repRange" | "plates" | "bar" | "comeback">;

/** The rep range someone already trains a lift in, from their recent sets at the main weight. */
export function habit(sessions: LoggedSet[][]): RepGoal {
  const reps = sessions.slice(0, 6).flatMap((s) => mainSets(s).map((x) => x.reps)).sort((a, b) => a - b);
  const mid = reps[Math.floor(reps.length / 2)];
  if (mid == null) return { min: STANDARD_RANGE.repMin, max: STANDARD_RANGE.repMax };
  if (mid <= 5) return { min: 4, max: 6 };
  if (mid <= 7) return { min: 6, max: 8 };
  if (mid <= 12) return { min: 8, max: 12 };
  return mid <= 15 ? { min: 12, max: 15 } : { min: 15, max: 20 };
}

/** The sets done at the weight most sets used (the heavier one if it's a tie), so ramp-up and back-off sets don't count against anyone. */
export function mainSets(sets: LoggedSet[]): LoggedSet[] {
  const loaded = sets.filter((s) => (s.kg ?? 0) > 0);
  if (!loaded.length) return sets;
  const count = new Map<number, number>();
  for (const s of loaded) count.set(s.kg!, (count.get(s.kg!) ?? 0) + 1);
  const base = [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  return loaded.filter((s) => s.kg === base);
}

const planned = (sets: LoggedSet[], goal: RepGoal, t: string): RoutineExercise => ({
  exercise_template_id: t,
  sets: sets.map((s) => ({ type: "normal", weight_kg: s.kg, reps: goal.min, rep_range: { start: goal.min, end: goal.max } })),
});

/** Run the rules over a lift's sessions, oldest first, and return the last one's result. */
function replay(sessions: Session[], t: string, title: string, rule: RuleConfig, goal: RepGoal, since: number, units: Units, side?: Side): ChangeItem {
  const one = (s: Session, state: RuleState) => {
    const sets = mainSets(s.sets);
    const before = planned(sets, goal, t);
    const done: WorkoutExercise = { exercise_template_id: t, sets: sets.map((x) => ({ type: "normal", weight_kg: x.kg, reps: x.reps })) };
    return { before, sets, r: progress(before, done, rule, state, units, s.reply ?? null) };
  };
  let first = sessions.findIndex((s) => s.at >= since);
  if (first === -1) first = sessions.length - 1;
  let state: RuleState = {};
  if (first > 0) {
    const { lastKg, lastReps, lastSets } = one(sessions[first - 1], {}).r.state;
    state = { lastKg, lastReps, lastSets };
  }
  let out!: ChangeItem;
  for (const s of sessions.slice(first)) {
    const { before, sets, r } = one(s, state);
    out = { side, index: 0, templateId: t, title, ruleKind: rule.kind, changed: r.changed, before: before.sets, after: r.sets, reason: r.reason, prevState: state, nextState: r.state, done: sets.map((x) => ({ weight_kg: x.kg, reps: x.reps })) };
    state = r.state;
  }
  return out;
}

const topKg = (sets: Array<{ weight_kg?: number | null }>) => Math.max(0, ...sets.map((s) => s.weight_kg ?? 0));
const ONE_SIDED = /\b(single|one)[ -]?(arm|leg|side)|unilateral\b/i;

/** Is this exercise a left and right pair in any of their routines? The same test the routines use. */
const inPairs = (rules: RulesRecord, t: string) =>
  Object.values(rules.routines).some((r) => {
    const all = Object.values(r.exercises).sort((a, b) => a.index - b.index);
    const auto = autoSides(all.map((e) => ({ exercise_template_id: e.templateId })));
    return all.some((e, i) => e.templateId === t && resolveSide({ side: e.side, index: i }, auto));
  });

/** Next targets for everything in the log, most recently trained first. Pure, so the demo uses it too. */
export function myLifts(rec: LiftsRecord, rules: RulesRecord, history: ChangeRecord[], user: Lifter, now = Date.now()): MyLift[] {
  const { units } = user;
  const inUnit = (kg: number) => Number(toUnit(kg, units).toFixed(2));
  const home = homeModel(rules, history, units);
  const routines = new Map([home.next, ...home.others].filter((r) => r != null && r.status !== "off").map((r) => [r!.id, r!]));
  const workouts = [...rec.workouts].sort((a, b) => b.at - a.at);
  const away = workouts.length ? daysBetween(workouts[0].at, now) : 0;
  const off = user.comeback === false ? null : breakPct(away);

  // Newest first: every session of each exercise, with the times it was in the workout twice kept apart.
  const byLift = new Map<string, Array<{ w: LoggedWorkout; entries: LoggedLift[] }>>();
  for (const w of workouts) {
    for (const t of new Set(w.lifts.map((l) => l.t))) {
      const entries = w.lifts.filter((l) => l.t === t && l.sets.length);
      if (entries.length) byLift.set(t, [...(byLift.get(t) ?? []), { w, entries }]);
    }
  }

  const out: MyLift[] = [];
  for (const [t, seen] of byLift) {
    const title = seen[0].entries[0].title;
    const managed = Object.values(rules.routines).flatMap((r) => Object.values(r.exercises).filter((e) => e.templateId === t));
    // Twice in one workout means left and right when the name says so, when a routine has it that way, or when they always do it.
    const twice = seen[0].entries.length === 2 && (ONE_SIDED.test(title) || seen[1]?.entries.length === 2 || inPairs(rules, t));
    const sides: Array<Side | undefined> = twice ? ["left", "right"] : [undefined];
    const mine = rec.goals[t];
    const goal = mine?.own ? { min: mine.min, max: mine.max, from: "own" as const } : user.repRange ? { ...user.repRange, from: "default" as const } : { ...(mine ?? habit(seen.map((s) => s.entries[0].sets))), from: "habit" as const };
    const info = rec.info[t] ?? {};
    const template = { id: t, type: info.type, equipment: info.equipment, primary_muscle_group: info.muscle };
    const known = managed.find((e) => e.stack?.length) ?? managed[0];
    const seenKg = [...new Set(seen.flatMap((s) => s.entries.flatMap((e) => e.sets.map((x) => x.kg ?? 0))).filter((k) => k > 0).map((k) => Math.round(k * 100) / 100))].sort((a, b) => a - b);
    const rule: RuleConfig = { ...defaultIncrement(info.equipment, info.muscle, units), ...(known ? { increment: known.rule.increment, roundStep: known.rule.roundStep, stackKg: known.stack } : {}), kind: "double", repMin: goal.min, repMax: goal.max, seenKg };
    const since = Math.max(rec.since, mine?.at ?? 0);

    const pair = sides.map((side, i) => {
      const sessions: Session[] = seen
        .filter((s) => !twice || s.entries.length === 2)
        .map((s) => ({ at: s.w.at, workout: s.w, sets: twice ? s.entries[i].sets : s.entries.flatMap((e) => e.sets), reply: (twice ? s.entries[i] : s.entries.find((e) => e.reply))?.reply }))
        .slice(0, 12)
        .reverse();
      return { side, sessions, item: replay(sessions, t, title, rule, goal, since, units, side) };
    });
    if (twice) evenOutSides(pair.map((p) => p.item), () => managed.every((e) => e.keepEven !== false), units);

    for (const { side, sessions, item } of pair) {
      const last = sessions.at(-1)!;
      const reps = mainSets(last.sets).map((s) => s.reps).join(", ");
      const base: Pick<MyLift, "key" | "templateId" | "title" | "side" | "lastAt" | "past"> = {
        key: `${t}${side ? `:${side}` : ""}`,
        templateId: t,
        title,
        side,
        lastAt: new Date(last.at).toISOString(),
        past: [...sessions].reverse().slice(0, 4).map((s) => ({ at: new Date(s.at).toISOString(), text: said(s.sets, units) })),
      };
      // Last done from a routine NextSet looks after: its target is already filled in there, so say the same thing.
      const r = last.workout.routineId ? routines.get(last.workout.routineId) : undefined;
      const there = r?.lifts.find((l) => l.side === side && l.key.endsWith(`:${t}`) && l.to != null && l.why);
      if (r && there) {
        out.push({ ...base, to: there.to, sets: there.sets, delta: there.delta, load: there.load, why: there.why!, held: there.held, fills: there.fills, routine: { id: r.id, title: r.title } });
        continue;
      }
      const start = topKg(item.before);
      if (!isProgressable(template) || start <= 0) {
        out.push({ ...base, to: null, sets: `${last.sets.length} ${last.sets.length === 1 ? "set" : "sets"}`, delta: 0, why: `Try to beat ${reps}.`, fills: last.sets.map(() => 0) });
        continue;
      }
      let after = item.after;
      let why = item.reason;
      if (off) {
        const e = ease({ exercise_template_id: t, sets: item.after }, rule, item.nextState, units, 1 - off, `${breakLength(away)} since your last workout, so start lighter.`);
        if (e.changed) [after, why] = [e.sets, e.reason];
      }
      const to = topKg(after);
      const load = user.plates !== false && usesStandardBar(info.equipment, title) ? loadText(to, units, user.bar) : null;
      out.push({ ...base, to: inUnit(to), sets: setsLabel(after), delta: Number((inUnit(to) - inUnit(start)).toFixed(2)), ...(load ? { load } : {}), why, held: item.heldForSide, fills: itemFills(item), goal });
    }
  }
  return out;
}

/** "12, 11, 10 at 60 kg", or "10 at 40 kg, then 12, 12 at 60 kg" when the weight changed. */
function said(sets: LoggedSet[], units: Units): string {
  const runs: LoggedSet[][] = [];
  for (const s of sets) {
    const run = runs.at(-1);
    if (run && run[0].kg === s.kg) run.push(s);
    else runs.push([s]);
  }
  return runs.map((r) => `${r.map((s) => s.reps).join(", ")}${(r[0].kg ?? 0) > 0 ? ` at ${Number(toUnit(r[0].kg!, units).toFixed(2))} ${units}` : ""}`).join(", then ");
}
