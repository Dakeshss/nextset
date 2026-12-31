import type { ChangeItem } from "./store";
import type { RoutineSet, RuleConfig, RuleKind } from "./types";

const isWorking = (s: { type?: string }) => !s.type || s.type === "normal" || s.type === "failure";

/** How full each piece of the rim is: reps done against the reps that earn more weight. */
export function fillsFor(done: Array<{ reps: number | null }>, sets: RoutineSet[], rule?: Pick<RuleConfig, "kind" | "repMax" | "targetReps">): number[] {
  const planned = sets.filter(isWorking);
  return planned.map((s, i) => {
    const reps = done[i]?.reps ?? 0;
    const target = (rule?.kind === "double" ? rule.repMax : rule?.targetReps) ?? s.rep_range?.end ?? s.reps ?? 0;
    return target > 0 ? Math.min(1, reps / target) : 0;
  });
}

/**
 * The reps that would have earned more weight, as the session's own note put it ("range 8-12",
 * "target 5x5"). The routine's sets can't say: they may still hold plain numbers from Hevy.
 */
export function goalReps(reason: string): number | undefined {
  const m = /\(range \d+-(\d+)\)|\(target \d+x(\d+)\)/.exec(reason);
  return m ? Number(m[1] ?? m[2]) : undefined;
}

/** The rim for a finished session. Going up always shows a full one, whatever rule earned it. */
export function itemFills(i: Pick<ChangeItem, "before" | "after" | "done" | "changed" | "ruleKind" | "heldForSide" | "reason">): number[] {
  const planned = i.before.filter(isWorking);
  const top = (s: RoutineSet[]) => Math.max(0, ...s.filter(isWorking).map((x) => x.weight_kg ?? 0));
  if (i.heldForSide || (i.changed && top(i.after) > top(i.before) + 0.001)) return planned.map(() => 1);
  const goal = goalReps(i.reason);
  return fillsFor(i.done ?? [], i.before, { kind: i.ruleKind as RuleKind, repMax: goal, targetReps: goal });
}
