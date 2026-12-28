"use client";

import { useState } from "react";
import { fillsFor } from "@/lib/plate";
import { readReply, type Reply } from "@/lib/replies";
import { progress } from "@/lib/rules/engine";
import type { RoutineExercise, RuleConfig } from "@/lib/types";
import HevyCard from "../HevyCard";
import Plate from "../Plate";
import { useRoll } from "../useRoll";

const RULE: RuleConfig = { kind: "double", increment: 2.5, roundStep: 2.5, repMin: 8, repMax: 12 };
const ROUTINE: RoutineExercise = { exercise_template_id: "bench", sets: [1, 2, 3].map(() => ({ type: "normal", weight_kg: 60, reps: null, rep_range: { start: 8, end: 12 } })) };
const EXAMPLES: Array<{ say: string; reps: number[] }> = [
  { say: "too heavy", reps: [9, 8, 8] },
  { say: "shoulder hurt a bit", reps: [12, 12, 12] },
  { say: "too easy", reps: [12, 11, 11] },
  { say: "slept badly", reps: [7, 6, 5] },
];

/** Type on an exercise in Hevy and NextSet answers. Uses the same phrase reader and rules as the live app. */
export default function Replies() {
  const [i, setI] = useState(0);
  const [own, setOwn] = useState("");
  const [n, setN] = useState(0);
  const ex = EXAMPLES[i];
  const say = own || ex.say;
  const reps = ex.reps;
  const reply: Reply | null = readReply(say);
  const r = progress(ROUTINE, { exercise_template_id: "bench", sets: reps.map((x) => ({ type: "normal", weight_kg: 60, reps: x })) }, RULE, { fails: 1, lastKg: 60, lastReps: 26, lastSets: 3 }, "kg", reply);
  const kg = r.sets[0].weight_kg ?? 60;
  const shown = useRoll(kg);
  const choose = (k: number) => {
    setI(k);
    setOwn("");
    setN((x) => x + 1);
  };
  return (
    <div className="talk">
      <div>
        <div className="talk-chips" role="group" aria-label="Things you could type in Hevy">
          {EXAMPLES.map((e, k) => (
            <button key={e.say} className="talk-chip" aria-pressed={!own && k === i} onClick={() => choose(k)}>
              {e.say}
            </button>
          ))}
        </div>
        <label className="talk-own">
          Or type your own
          <input type="text" value={own} maxLength={60} placeholder="felt really easy" onChange={(e) => setOwn(e.target.value)} />
        </label>
        <p className="muted small talk-help" aria-live="polite">
          {own && !reply ? "NextSet doesn't react to that one, so your reps decide as usual. It only listens for a short list of phrases." : "It's a fixed list of phrases, not AI, so the same words always do the same thing."}
        </p>
      </div>
      <div className="talk-plate">
        <Plate key={`${n}:${kg}`} fills={fillsFor(reps.map((x) => ({ reps: x })), ROUTINE.sets, RULE)} value={Number(shown.toFixed(2))} unit="kg" foot={reps.join(", ") + " reps"} spin={kg > 60 ? "up" : kg < 60 ? "down" : "hold"} label={`Next time: ${kg} kg`} />
      </div>
      <HevyCard name="Bench Press (Barbell)" sets={r.sets} before={ROUTINE.sets} typed={say} note={`NextSet: ${r.reason}`} />
    </div>
  );
}
