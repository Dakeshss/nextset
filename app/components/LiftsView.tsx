"use client";

import Link from "next/link";
import { useState } from "react";
import { clearLiftGoal, saveLiftGoal } from "@/app/actions";
import type { MyLift } from "@/lib/lifts";
import { rangeText } from "@/lib/rules/guess";
import type { Units } from "@/lib/types";
import { ago, shortDay } from "@/lib/when";
import Plate from "./Plate";
import Submit from "./Submit";

const FROM = { own: "your choice for this lift", default: "your range in Settings", habit: "the range you've been training in" } as const;

function Lift({ l, units, now, tz, demo }: { l: MyLift; units: Units; now: number; tz: string; demo: boolean }) {
  const full = l.fills.filter((f) => f >= 1).length;
  return (
    <details className="mylift">
      <summary>
        <Plate fills={l.fills} tone="go" label={l.to == null ? "No weight to track" : `${full} of ${l.fills.length} sets at the target last time`} />
        <span className="mylift-name">
          <b>
            {l.title}
            {l.side && <span className="side-tag">{l.side === "left" ? "Left" : "Right"}</span>}
          </b>
          <span className="muted small">
            {l.sets}
            {l.routine ? `. Ready in ${l.routine.title}` : `. Last done ${ago(l.lastAt, now, tz)}`}
          </span>
        </span>
        <span className="lift-to">
          {l.to == null ? (
            <span className="small muted">{l.why}</span>
          ) : (
            <>
              <b>
                {l.to} {units}
              </b>
              <span className={`small ${l.delta > 0 ? "up" : l.delta < 0 ? "down" : "muted"}`}>{l.delta ? `${l.delta > 0 ? "+" : "−"}${Math.abs(l.delta)} ${units}` : l.held ? "waiting for the other side" : "same as last time"}</span>
            </>
          )}
        </span>
      </summary>
      <div className="mylift-more">
        {l.to != null && <p>{l.why}</p>}
        {l.load && <p>Load {l.load}.</p>}
        <table className="past">
          <caption className="sr-only">Last sessions</caption>
          <tbody>
            {l.past.map((p) => (
              <tr key={p.at}>
                <th scope="row" className="muted">
                  {shortDay(p.at, tz)}
                </th>
                <td>{p.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {l.routine && !demo && (
          <p className="small">
            <span className="muted">These weights are filled in when you start {l.routine.title} in Hevy.</span> <Link href={`/routines/${l.routine.id}`}>Change its rules</Link>
          </p>
        )}
        {l.goal && !demo && (
          <div className="mylift-goal">
            <p className="small muted">
              Working in {rangeText(l.goal)} reps, {FROM[l.goal.from]}.
            </p>
            <form action={saveLiftGoal} className="range-own" key={rangeText(l.goal)}>
              <input type="hidden" name="lift" value={l.templateId} />
              <label>
                From
                <input type="number" name="rangeLow" min={1} max={30} inputMode="numeric" required defaultValue={l.goal.min} />
              </label>
              <label>
                To
                <input type="number" name="rangeHigh" min={1} max={30} inputMode="numeric" required defaultValue={l.goal.max} />
              </label>
              <Submit className="btn small" busy="Saving">
                Save reps
              </Submit>
            </form>
            {l.goal.from === "own" && (
              <form action={clearLiftGoal}>
                <input type="hidden" name="lift" value={l.templateId} />
                <Submit className="btn small ghost">Go back to my usual range</Submit>
              </form>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

/** Every exercise with its next target. The search box is for standing at the machine with one hand free. */
export default function LiftsView({ lifts, units, now, tz, demo = false }: { lifts: MyLift[]; units: Units; now: number; tz: string; demo?: boolean }) {
  const [find, setFind] = useState("");
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = lifts.filter((l) => words.every((w) => l.title.toLowerCase().includes(w)));
  return (
    <>
      {lifts.length > 5 && (
        <input type="search" className="find" placeholder="Find a lift" aria-label="Find a lift" value={find} onChange={(e) => setFind(e.target.value)} autoComplete="off" />
      )}
      <div className="next mylifts">
        {shown.map((l) => (
          <Lift key={l.key} l={l} units={units} now={now} tz={tz} demo={demo} />
        ))}
        {!shown.length && <p className="muted" style={{ margin: 0 }}>No lift called “{find}” in your last workouts.</p>}
      </div>
    </>
  );
}
