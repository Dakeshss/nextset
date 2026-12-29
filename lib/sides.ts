import type { ChangeItem, ExerciseRule } from "./store";
import type { RoutineExercise, RoutineSet } from "./types";
import { fmt } from "./units";

/**
 * Single-arm / single-leg tracking. Hevy has no left/right split, so people
 * add the same exercise twice. NextSet treats the pair as left and right:
 * each side progresses on its own reps, they can be kept at the same weight,
 * and the Progress page shows the imbalance.
 */
export type Side = "left" | "right";
export type SideSetting = Side | "none" | undefined; // undefined = auto

export const SIDE_LABEL: Record<Side, string> = { left: "Left", right: "Right" };

/** An exercise that appears exactly twice in a routine is a left/right pair: first is left. */
export function autoSides(exercises: Pick<RoutineExercise, "exercise_template_id">[]): Map<number, Side> {
  const at = new Map<string, number[]>();
  exercises.forEach((e, i) => at.set(e.exercise_template_id, [...(at.get(e.exercise_template_id) ?? []), i]));
  const out = new Map<number, Side>();
  for (const idx of at.values()) {
    if (idx.length === 2) {
      out.set(idx[0], "left");
      out.set(idx[1], "right");
    }
  }
  return out;
}

export function resolveSide(er: Pick<ExerciseRule, "side" | "index">, auto: Map<number, Side>): Side | undefined {
  if (er.side === "none") return undefined;
  return er.side ?? auto.get(er.index);
}

const working = (s: RoutineSet) => !s.type || s.type === "normal" || s.type === "failure";
const top = (sets: RoutineSet[]) => Math.max(0, ...sets.filter(working).map((s) => s.weight_kg ?? 0));

/**
 * Keep both sides at the same weight: a side that earned a jump waits until
 * the other side earns it too. Never lowers a side below where it started.
 */
export function evenOutSides(items: ChangeItem[], keepEven: (item: ChangeItem) => boolean, units: "kg" | "lb"): ChangeItem[] {
  const byTemplate = new Map<string, { left?: ChangeItem; right?: ChangeItem }>();
  for (const it of items) if (it.side) byTemplate.set(it.templateId, { ...byTemplate.get(it.templateId), [it.side]: it });
  for (const { left, right } of byTemplate.values()) {
    if (!left || !right) continue;
    for (const [me, other] of [[left, right], [right, left]] as const) {
      if (!keepEven(me)) continue;
      const before = top(me.before), after = top(me.after), otherAfter = top(other.after);
      if (after <= before || after <= otherAfter) continue;
      const cap = Math.max(before, otherAfter);
      me.after = me.after.map((s) => (working(s) && (s.weight_kg ?? 0) > cap ? { ...s, weight_kg: cap } : s));
      me.changed = JSON.stringify(me.after) !== JSON.stringify(me.before);
      const did = me.reason.replace(/\s*Next:.*$/s, "").trim();
      me.reason = `${did} Earned ${fmt(after, units)}, but staying at ${fmt(cap, units)} until your ${SIDE_LABEL[other.side!].toLowerCase()} side gets there too.`;
      me.heldForSide = true;
      me.earnedKg = after;
    }
  }
  return items;
}
