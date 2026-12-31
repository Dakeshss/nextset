"use client";

import { useState } from "react";
import { RANGE_CHOICES, rangeText } from "@/lib/rules/guess";
import type { RepGoal } from "@/lib/types";

const FOR: Record<string, string> = { "4-6": "Heaviest", "6-8": "Heavy", "8-12": "Standard", "12-15": "Lighter" };

/** Pick the reps to work in: leave each routine as it is, a common range, or your own two numbers. */
export default function RangePicker({ value }: { value?: RepGoal }) {
  const listed = value && RANGE_CHOICES.some((r) => r.min === value.min && r.max === value.max);
  const [pick, setPick] = useState(value ? (listed ? rangeText(value) : "own") : "routine");
  const radio = (v: string) => <input type="radio" name="range" value={v} checked={pick === v} onChange={() => setPick(v)} />;
  return (
    <fieldset className="ranges">
      <legend className="sr-only">Rep range</legend>
      <label className="range wide">
        {radio("routine")}
        <span>
          <b>Keep the reps in my routines</b>
          <span className="muted small">Lifts with no reps set aim for 8-12.</span>
        </span>
      </label>
      {RANGE_CHOICES.map((r) => (
        <label className="range" key={r.min}>
          {radio(rangeText(r))}
          <span>
            <b className="num">{rangeText(r)}</b>
            <span className="muted small">{FOR[rangeText(r)]}</span>
          </span>
        </label>
      ))}
      <label className="range wide">
        {radio("own")}
        <span>
          <b>My own range</b>
        </span>
      </label>
      {pick === "own" && (
        <div className="range-own">
          <label>
            From
            <input type="number" name="rangeLow" min={1} max={30} inputMode="numeric" required defaultValue={value && !listed ? value.min : undefined} />
          </label>
          <label>
            To
            <input type="number" name="rangeHigh" min={1} max={30} inputMode="numeric" required defaultValue={value && !listed ? value.max : undefined} />
          </label>
          <span>reps</span>
        </div>
      )}
    </fieldset>
  );
}
