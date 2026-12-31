import { itemFills } from "./plate";
import { autoSides, resolveSide } from "./sides";
import type { ChangeItem, ChangeRecord, RulesRecord } from "./store";
import type { RoutineSet, Units } from "./types";
import { toUnit } from "./units";

const isWorking = (s: RoutineSet) => !s.type || s.type === "normal" || s.type === "failure";
const top = (sets: RoutineSet[]) => Math.max(0, ...sets.filter(isWorking).map((s) => s.weight_kg ?? 0));

export interface HomeLift {
  key: string;
  title: string;
  side?: "left" | "right";
  /** How full the rim is after the last session. */
  fills: number[];
  /** Next target weight, in the lifter's units. Null for bodyweight, timed or never logged. */
  to: number | null;
  /** "3 sets of 8-12". */
  sets: string;
  /** Change made after the last session, in the lifter's units. */
  delta: number;
  load?: string;
  why?: string;
  held?: boolean;
}

export interface HomeRoutine {
  id: string;
  title: string;
  /** ready: updated and waiting in Hevy. waiting: needs a yes. undone: they took the last update back. new: no workout yet. off: not managed. */
  status: "ready" | "waiting" | "undone" | "new" | "off";
  lastAt?: string;
  lifts: HomeLift[];
}

export interface Stuck {
  routineId: string;
  key: string;
  title: string;
  kg: number;
  canWiden: boolean;
  history: Array<{ date: string; reps: string; kg: number }>;
}

export function setsLabel(sets: RoutineSet[]): string {
  const w = sets.filter(isWorking);
  if (!w.length) return "";
  const label = (s: RoutineSet) => (s.rep_range?.end != null ? `${s.rep_range.start}-${s.rep_range.end}` : s.reps != null ? `${s.reps}` : s.duration_seconds != null ? `${s.duration_seconds} s` : "");
  // Sets can differ (11 then 7): say all of them, not just the first.
  const labels = w.map(label);
  const each = labels.every((l) => l === labels[0]) ? labels[0] : labels.filter(Boolean).join(", ");
  return `${w.length} ${w.length === 1 ? "set" : "sets"}${each ? ` of ${each}` : ""}`;
}

/** What's in Hevy now for this exercise, going by the newest change that touched it. */
const current = (c: ChangeRecord, i: ChangeItem) => (c.status === "undone" || c.status === "rejected" || c.status === "pending" ? i.before : i.after);

/** The line under a lift. After an undo or a skip, the old note would describe weights that aren't there. */
function whyNow(c: ChangeRecord, i: ChangeItem, inUnit: (kg: number) => number, units: Units): string {
  const from = top(i.before), to = top(i.after);
  if (!i.changed || (c.status !== "undone" && c.status !== "rejected")) return i.reason;
  const did = c.status === "undone" ? "You undid" : "You skipped";
  return Math.abs(to - from) > 0.001 ? `${did} the change to ${inUnit(to)} ${units}, so it's still ${inUnit(from)} ${units}.` : `${did} the last change here.`;
}

/** Everything the home screen shows, worked out from rules and history. Pure, so the demo uses it too. */
export function homeModel(rules: RulesRecord, history: ChangeRecord[], units: Units): { next: HomeRoutine | null; others: HomeRoutine[]; stuck: Stuck[] } {
  const inUnit = (kg: number) => Number(toUnit(kg, units).toFixed(2));
  const live = history.filter((c) => c.status !== "error" && c.error !== "redone");
  const stuck: Stuck[] = [];
  const all: HomeRoutine[] = Object.values(rules.routines).map((rr) => {
    const mine = live.filter((c) => c.routineId === rr.routineId);
    const sessions = mine.filter((c) => !c.kind);
    const entries = Object.entries(rr.exercises).sort((a, b) => a[1].index - b[1].index);
    const auto = autoSides(entries.map(([, e]) => ({ exercise_template_id: e.templateId })));
    const lifts = entries.map(([key, er]): HomeLift => {
      const side = resolveSide(er, auto);
      const match = (i: ChangeItem) => i.templateId === er.templateId && (i.side ?? undefined) === side;
      const newest = mine.find((c) => c.items.some(match));
      const trained = sessions.find((c) => c.items.some(match));
      const item = newest?.items.find(match);
      const session = trained?.items.find(match);
      if (!newest || !item) return { key, title: er.title, side, fills: [0, 0, 0], to: null, sets: "", delta: 0 };
      const now = current(newest, item);
      const kg = top(now);
      const stands = trained && trained.status !== "undone" && trained.status !== "rejected";
      if (session?.stall && stands && rr.enabled && er.stallSeen !== trained.id && trained === sessions[0] && newest === trained && kg > 0 && !stuck.some((s) => s.title === er.title)) {
        stuck.push({
          routineId: rr.routineId,
          key,
          title: er.title,
          kg: inUnit(kg),
          canWiden: er.rule.kind === "double",
          history: sessions
            .flatMap((c) => c.items.filter((i) => match(i) && i.done?.length).map((i) => ({ date: c.trainedAt ?? c.createdAt, reps: i.done!.map((d) => d.reps).join(", "), kg: inUnit(i.done![0].weight_kg ?? 0) })))
            .slice(0, 3)
            .reverse(),
        });
      }
      return {
        key,
        title: er.title,
        side,
        fills: session ? itemFills(session) : now.filter(isWorking).map(() => 0),
        to: kg > 0 ? inUnit(kg) : null,
        sets: setsLabel(now),
        delta: newest.status === "applied" ? Number((inUnit(top(item.after)) - inUnit(top(item.before))).toFixed(2)) : 0,
        load: newest.status === "applied" ? item.load : undefined,
        why: er.rule.kind === "hold" ? undefined : whyNow(newest, item, inUnit, units),
        held: newest.status === "undone" ? undefined : item.heldForSide,
      };
    });
    const status = !rr.enabled ? "off" : mine.some((c) => c.status === "pending") ? "waiting" : sessions.length ? (mine[0].status === "undone" ? "undone" : "ready") : "new";
    return { id: rr.routineId, title: rr.title, status, lastAt: sessions[0]?.trainedAt ?? sessions[0]?.createdAt, lifts };
  });
  // Up next: the routine it's been longest since they trained.
  const on = all.filter((r) => r.status !== "off");
  const next = [...on].sort((a, b) => Number(!a.lastAt) - Number(!b.lastAt) || (a.lastAt ?? "").localeCompare(b.lastAt ?? "") || a.title.localeCompare(b.title))[0] ?? null;
  const others = all.filter((r) => r !== next).sort((a, b) => Number(a.status === "off") - Number(b.status === "off") || (a.lastAt ?? "9").localeCompare(b.lastAt ?? "9") || a.title.localeCompare(b.title));
  return { next, others, stuck };
}

/** One line for a change: "Bench Press up to 62.5 kg, 2 at the same weight". */
export function headline(c: ChangeRecord, units: Units): string {
  const v = (kg: number) => `${Number(toUnit(kg, units).toFixed(2))} ${units}`;
  const name = (i: ChangeItem) => i.title.replace(/\s*\([^)]*\)$/, "") + (i.side ? ` (${i.side})` : "");
  const moved = c.items.filter((i) => i.changed && Math.abs(top(i.after) - top(i.before)) > 0.001);
  const parts = moved.slice(0, 2).map((i) => `${name(i)} ${top(i.after) > top(i.before) ? "up" : "down"} to ${v(top(i.after))}`);
  if (moved.length > 2) parts.push(`${moved.length - 2} more`);
  const rest = c.items.length - moved.length;
  if (!moved.length && !c.kind) {
    const more = c.items.reduce((n, i) => n + Number(/\+(\d+) reps? on last time/.exec(i.reason)?.[1] ?? 0), 0);
    if (more) return `${more} more ${more === 1 ? "rep" : "reps"} than last time, same weights`;
    parts.push(rest === 1 ? "same weight" : "same weights");
  } else if (rest && !c.kind) parts.push(`${rest} at the same weight`);
  return parts.join(", ") || c.items[0]?.reason || "";
}
