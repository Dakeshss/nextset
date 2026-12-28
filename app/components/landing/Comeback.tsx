"use client";

import { useMemo, useState } from "react";
import { breakLength, breakPct } from "@/lib/rules/comeback";
import { ease, progress } from "@/lib/rules/engine";
import type { RoutineExercise, RuleConfig } from "@/lib/types";

const RULE: RuleConfig = { kind: "linear", increment: 5, roundStep: 2.5, targetReps: 5 };
const SQUAT: RoutineExercise = { exercise_template_id: "squat", sets: [1, 2, 3].map(() => ({ type: "normal", weight_kg: 100, reps: 5 })) };

/** The first session back after a break, and each one after until the old weight. */
function climb(weeks: number): number[] {
  const pct = breakPct(weeks * 7);
  if (!pct) return [100];
  let r = ease(SQUAT, RULE, {}, "kg", 1 - pct, "");
  const out = [r.sets[0].weight_kg!];
  while (out.at(-1)! < 100 && out.length < 12) {
    r = progress({ ...SQUAT, sets: r.sets }, { exercise_template_id: "squat", sets: r.sets.map((s) => ({ ...s })) }, RULE, r.state, "kg");
    out.push(r.sets[0].weight_kg!);
  }
  return out;
}

export default function Comeback() {
  const [weeks, setWeeks] = useState(8);
  const path = useMemo(() => climb(weeks), [weeks]);
  const h = (kg: number) => `${((kg - 55) / 50) * 100}%`;
  const sessions = path.length - 1;
  return (
    <div className="back">
      <div className="back-chart" role="img" aria-label={weeks < 2 ? "No change to your weights" : `Squat: 100 kg before, then ${path.join(", ")} kg`}>
        <div className="bar was" style={{ height: h(100) }}>
          <b>100</b>
        </div>
        <div className="gap" style={{ flexGrow: 0.25 + weeks * 0.11 }}>
          <span>{weeks === 0 ? "no break" : weeks === 1 ? "1 week off" : `${weeks} weeks off`}</span>
        </div>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className={`bar ${path[i] == null ? "none" : ""} ${path[i] === 100 ? "there" : ""}`} style={{ height: path[i] == null ? 0 : h(path[i]) }}>
            {path[i] != null && <b>{path[i]}</b>}
          </div>
        ))}
      </div>
      <input type="range" min={0} max={20} value={weeks} aria-label="Weeks off" aria-valuetext={`${weeks} weeks`} onChange={(e) => setWeeks(Number(e.target.value))} style={{ "--at": `${(weeks / 20) * 100}%` } as React.CSSProperties} />
      <p className="sides-says" aria-live="polite">
        {weeks < 2
          ? "Less than two weeks changes nothing. You pick up where you left off."
          : `After ${breakLength(weeks * 7)} you start back at ${path[0]} kg and you're on 100 kg again in ${sessions} good ${sessions === 1 ? "session" : "sessions"}.`}
      </p>
    </div>
  );
}
