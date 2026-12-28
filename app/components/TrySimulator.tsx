"use client";

import { useMemo, useState } from "react";
import { loadText } from "@/lib/loading";
import { fillsFor } from "@/lib/plate";
import { breakLength, breakPct } from "@/lib/rules/comeback";
import { ease, progress } from "@/lib/rules/engine";
import { scaleWarmups } from "@/lib/warmups";
import type { RoutineExercise, RoutineSet, RuleConfig, RuleState } from "@/lib/types";
import HevyCard from "./HevyCard";
import Plate from "./Plate";
import { useRoll } from "./useRoll";

/**
 * The landing page's hero: set the reps you'd do, press Save, and see what
 * NextSet writes into the Hevy routine. Runs the real rules engine in the
 * browser, so no account is needed and nothing is sent anywhere.
 */
type Preset = { id: string; name: string; tab: string; goal: string; foot: string; bar: boolean; rule: RuleConfig; sets: RoutineSet[]; start: number[] };

const range = (n: number, kg: number, lo: number, hi: number): RoutineSet[] =>
  Array.from({ length: n }, () => ({ type: "normal", weight_kg: kg, reps: null, rep_range: { start: lo, end: hi } }));
const fixed = (n: number, kg: number, reps: number): RoutineSet[] => Array.from({ length: n }, () => ({ type: "normal", weight_kg: kg, reps }));

const PRESETS: Preset[] = [
  { id: "bench", name: "Bench Press (Barbell)", tab: "Bench", goal: "Reach 12 reps on every set and the weight goes up.", foot: "8 to 12 reps", bar: true, rule: { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 }, sets: [{ type: "warmup", weight_kg: 40, reps: 8 }, ...range(3, 60, 8, 12)], start: [12, 11, 10] },
  { id: "squat", name: "Squat (Barbell)", tab: "Squat", goal: "Hit 5 reps on all five sets and the weight goes up.", foot: "5 sets of 5", bar: true, rule: { kind: "linear", increment: 5, roundStep: 2.5, targetReps: 5 }, sets: fixed(5, 100, 5), start: [5, 5, 5, 5, 5] },
  { id: "pulldown", name: "Lat Pulldown (Cable)", tab: "Pulldown", goal: "This stack goes 45, 52, 59. NextSet only picks pins that exist.", foot: "8 to 12 reps", bar: false, rule: { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12, stackKg: [38, 45, 52, 59, 66, 73, 80] }, sets: range(3, 52, 8, 12), start: [10, 9, 8] },
];

const isWorking = (s: RoutineSet) => s.type !== "warmup";

/** What this lifter would likely do next session, so pressing Save again keeps the story going. */
function likely(rule: RuleConfig, reps: number[], moved: number): number[] {
  if (rule.kind !== "double") return reps.map(() => rule.targetReps ?? 5);
  const [lo, hi] = [rule.repMin ?? 8, rule.repMax ?? 12];
  if (moved > 0) return reps.map((_, i) => lo + Math.max(0, 1 - i));
  if (moved < 0) return reps.map(() => hi);
  return reps.map((r) => Math.min(hi, r + 1));
}

export default function TrySimulator() {
  const [pi, setPi] = useState(0);
  const preset = PRESETS[pi];
  const [routine, setRoutine] = useState<RoutineExercise>({ exercise_template_id: preset.id, sets: preset.sets });
  const [state, setState] = useState<RuleState>({});
  const [reps, setReps] = useState<number[]>(preset.start);
  const [last, setLast] = useState<{ before: RoutineSet[]; after: RoutineSet[]; reason: string } | null>(null);
  const [session, setSession] = useState(1);
  const [away, setAway] = useState(false);
  const [spin, setSpin] = useState<{ n: number; way: "up" | "down" | "hold" }>({ n: 0, way: "hold" });

  const working = useMemo(() => routine.sets.filter(isWorking), [routine]);
  const weight = working[0]?.weight_kg ?? 0;
  const shown = useRoll(weight);
  const fills = fillsFor(reps.map((r) => ({ reps: r })), routine.sets, preset.rule);

  const pick = (i: number) => {
    const p = PRESETS[i];
    setPi(i);
    setRoutine({ exercise_template_id: p.id, sets: p.sets });
    setState({});
    setReps(p.start);
    setLast(null);
    setSession(1);
    setAway(false);
  };

  const land = (r: { sets: RoutineSet[]; changed: boolean; reason: string; state: RuleState }) => {
    const after = r.changed ? scaleWarmups(routine.sets, r.sets, preset.rule.roundStep, "kg") : r.sets;
    const to = after.find(isWorking)?.weight_kg ?? 0;
    const load = preset.bar && to !== weight ? loadText(to, "kg") : null;
    setLast({ before: routine.sets, after, reason: r.reason + (load ? ` Load ${load}.` : "") });
    setRoutine({ ...routine, sets: after });
    setState(r.state);
    setReps((x) => likely(preset.rule, x, to - weight));
    setSpin((s) => ({ n: s.n + 1, way: to > weight ? "up" : to < weight ? "down" : "hold" }));
  };

  const save = () => {
    const done = { exercise_template_id: routine.exercise_template_id, sets: working.map((s, i) => ({ type: "normal", weight_kg: s.weight_kg, reps: reps[i] ?? 0 })) };
    land(progress(routine, done, preset.rule, state, "kg"));
    setSession((n) => n + 1);
    setAway(false);
  };

  /** Four weeks without a workout: what NextSet does before the first session back. */
  const takeBreak = () => {
    const days = 28;
    land(ease(routine, preset.rule, state, "kg", 1 - (breakPct(days) ?? 0), `${breakLength(days)} since your last workout.`));
    setAway(true);
  };

  const set = (i: number, v: number) => setReps((r) => r.map((x, j) => (j === i ? Math.max(0, Math.min(50, v)) : x)));

  return (
    <div className="sim" aria-label="Try NextSet: set your reps and see your next routine">
      <div className="sim-log">
        <div className="sim-tabs" role="tablist" aria-label="Exercise">
          {PRESETS.map((p, i) => (
            <button key={p.id} role="tab" aria-selected={i === pi} onClick={() => pick(i)}>
              {p.tab}
            </button>
          ))}
        </div>
        <p className="sim-goal">{away ? "Four weeks later. Log your first session back." : `Session ${session}. ${preset.goal}`}</p>
        <div className="sim-sets">
          {working.map((s, i) => (
            <div key={i} className={`sim-set ${fills[i] >= 1 ? "full" : ""}`}>
              <span>Set {i + 1}</span>
              <span className="stepper">
                <button type="button" aria-label={`Fewer reps on set ${i + 1}`} onClick={() => set(i, (reps[i] ?? 0) - 1)}>
                  −
                </button>
                <input inputMode="numeric" aria-label={`Reps on set ${i + 1}`} value={reps[i] ?? 0} onChange={(e) => set(i, Number(e.target.value.replace(/\D/g, "")) || 0)} />
                <button type="button" aria-label={`More reps on set ${i + 1}`} onClick={() => set(i, (reps[i] ?? 0) + 1)}>
                  +
                </button>
              </span>
            </div>
          ))}
        </div>
        <button className="btn primary big sim-save" onClick={save}>
          Save workout
        </button>
        <button className="btn small ghost sim-break" onClick={takeBreak} disabled={away}>
          Or take 4 weeks off
        </button>
      </div>
      <div className={`sim-plate ${spin.n || pi ? "" : "first"}`}>
        <Plate key={spin.n} fills={fills} value={Number(shown.toFixed(2))} unit="kg" foot={preset.foot} spin={spin.n ? spin.way : null} label={`${preset.name} at ${weight} kg. ${fills.filter((f) => f >= 1).length} of ${fills.length} sets at the target.`} />
      </div>
      <div className="sim-hevy">
        <p className="sim-goal">{last ? "Already in your Hevy routine" : "Your routine in Hevy"}</p>
        <HevyCard name={preset.name} sets={last ? last.after : routine.sets} before={last?.before} note={last ? `NextSet: ${last.reason}` : null} />
      </div>
    </div>
  );
}
