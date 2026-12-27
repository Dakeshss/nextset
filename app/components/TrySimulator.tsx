"use client";

import { useMemo, useState } from "react";
import { breakLength, breakPct } from "@/lib/rules/comeback";
import { ease, progress } from "@/lib/rules/engine";
import { scaleWarmups } from "@/lib/warmups";
import type { RoutineExercise, RoutineSet, RuleConfig, RuleState } from "@/lib/types";

/**
 * The landing page's hero: type the reps you'd do, press Save, and see what
 * NextSet writes into the Hevy routine. Runs the real rules engine in the
 * browser, so no account is needed and nothing is sent anywhere.
 */
type Preset = { id: string; name: string; label: string; rule: RuleConfig; sets: RoutineSet[]; start: number[] };

const range = (n: number, kg: number, lo: number, hi: number): RoutineSet[] =>
  Array.from({ length: n }, () => ({ type: "normal", weight_kg: kg, reps: null, rep_range: { start: lo, end: hi } }));
const fixed = (n: number, kg: number, reps: number): RoutineSet[] => Array.from({ length: n }, () => ({ type: "normal", weight_kg: kg, reps }));

const PRESETS: Preset[] = [
  { id: "bench", name: "Bench Press (Barbell)", label: "Double progression · 8-12", rule: { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 }, sets: [{ type: "warmup", weight_kg: 40, reps: 8 }, ...range(3, 60, 8, 12)], start: [12, 11, 10] },
  { id: "squat", name: "Squat (Barbell)", label: "Linear · 5×5", rule: { kind: "linear", increment: 5, roundStep: 2.5, targetReps: 5 }, sets: fixed(5, 100, 5), start: [5, 5, 5, 5, 5] },
  { id: "pulldown", name: "Lat Pulldown (Cable)", label: "Double progression · 8-12", rule: { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 }, sets: range(3, 55, 8, 12), start: [10, 9, 8] },
];

const repsOf = (s: RoutineSet) => (s.rep_range ? `${s.rep_range.start}-${s.rep_range.end}` : String(s.reps ?? ""));
const kg = (v: number | null | undefined) => `${Number((v ?? 0).toFixed(2))}`;

export default function TrySimulator() {
  const [pi, setPi] = useState(0);
  const preset = PRESETS[pi];
  const [routine, setRoutine] = useState<RoutineExercise>({ exercise_template_id: preset.id, sets: preset.sets });
  const [state, setState] = useState<RuleState>({});
  const [reps, setReps] = useState<number[]>(preset.start);
  const [last, setLast] = useState<{ before: RoutineSet[]; after: RoutineSet[]; reason: string; changed: boolean } | null>(null);
  const [session, setSession] = useState(1);
  const [away, setAway] = useState(false);

  const working = useMemo(() => routine.sets.filter((s) => s.type !== "warmup"), [routine]);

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

  const save = () => {
    const done = { exercise_template_id: routine.exercise_template_id, sets: working.map((s, i) => ({ type: "normal", weight_kg: s.weight_kg, reps: reps[i] ?? 0 })) };
    const r = progress(routine, done, preset.rule, state, "kg");
    const after = r.changed ? scaleWarmups(routine.sets, r.sets, preset.rule.roundStep, "kg") : r.sets;
    setLast({ before: routine.sets, after, reason: r.reason, changed: r.changed });
    setRoutine({ ...routine, sets: after });
    setState(r.state);
    setSession((n) => n + 1);
    setAway(false);
  };

  /** Four weeks without a workout: what NextSet does before the first session back. */
  const takeBreak = () => {
    const days = 28;
    const r = ease(routine, preset.rule, state, "kg", 1 - (breakPct(days) ?? 0), `${breakLength(days)} since your last workout.`);
    const after = r.changed ? scaleWarmups(routine.sets, r.sets, preset.rule.roundStep, "kg") : r.sets;
    setLast({ before: routine.sets, after, reason: r.reason, changed: r.changed });
    setRoutine({ ...routine, sets: after });
    setState(r.state);
    setAway(true);
  };

  const shown = last ? last.after : routine.sets;
  let wi = 0;

  return (
    <div className="sim" aria-label="Try NextSet: enter your reps and see your next routine">
      <div className="sim-tabs" role="tablist">
        {PRESETS.map((p, i) => (
          <button key={p.id} role="tab" aria-selected={i === pi} className={i === pi ? "on" : ""} onClick={() => pick(i)}>
            {p.name.split(" (")[0]}
          </button>
        ))}
      </div>

      <div className="sim-step">
        <span className="sim-num">1</span> Log session {session} in Hevy <span className="muted small">({preset.label})</span>
      </div>
      <div className="sim-sets">
        {working.map((s, i) => (
          <label key={i} className="sim-set">
            <span className="muted small">
              Set {i + 1} · {kg(s.weight_kg)} kg
            </span>
            <span className="stepper">
              <button type="button" aria-label={`Fewer reps on set ${i + 1}`} onClick={() => setReps((r) => r.map((x, j) => (j === i ? Math.max(0, x - 1) : x)))}>
                −
              </button>
              <input inputMode="numeric" aria-label={`Reps on set ${i + 1}`} value={reps[i] ?? 0} onChange={(e) => setReps((r) => r.map((x, j) => (j === i ? Math.max(0, Math.min(50, Number(e.target.value.replace(/\D/g, "")) || 0)) : x)))} />
              <button type="button" aria-label={`More reps on set ${i + 1}`} onClick={() => setReps((r) => r.map((x, j) => (j === i ? Math.min(50, x + 1) : x)))}>
                +
              </button>
            </span>
          </label>
        ))}
      </div>
      <button className="btn primary sim-save" onClick={save}>
        Save workout
      </button>
      <button className="btn small ghost sim-break" onClick={takeBreak} disabled={away}>
        {away ? "4 weeks later: now log your first session back" : "Or take 4 weeks off"}
      </button>

      <div className="sim-step" style={{ marginTop: 14 }}>
        <span className="sim-num">2</span> Open the routine again: NextSet already updated it
      </div>
      <div className="phone sim-phone">
        <div className="ex">{preset.name}</div>
        <table>
          <thead>
            <tr>
              <th>Set</th>
              <th>kg</th>
              <th>Reps</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((s, i) => {
              const warm = s.type === "warmup";
              const label = warm ? "W" : String(++wi);
              const before = last?.before[i];
              const moved = !!last && before && before.weight_kg !== s.weight_kg;
              return (
                <tr key={i}>
                  <td>{label}</td>
                  <td>
                    {moved && <span className="was">{kg(before!.weight_kg)}</span>}
                    <b className={moved ? "now" : ""}>{kg(s.weight_kg)}</b>
                  </td>
                  <td>{repsOf(s)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="note" aria-live="polite">
          {last ? `NextSet: ${last.reason}` : "Press Save workout to see NextSet's note here."}
        </div>
      </div>
      <div className="muted small" style={{ marginTop: 8 }}>
        Runs NextSet&apos;s real rules in your browser. Keep logging sessions to see weight go up, holds, and the deload after repeated misses, or take a break and come back.
      </div>
    </div>
  );
}
