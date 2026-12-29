"use client";

import { useEffect, useRef, useState } from "react";
import PlateRoll from "../PlateRoll";

export type SideFrame = { left: number[]; right: number[]; kg: number; earned?: number; leftFull: boolean; rightFull: boolean; next: number };

/** Twelve sessions of a left/right pair, from the demo training log. Drag through them. */
export default function Sides({ frames }: { frames: SideFrame[] }) {
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!playing) return;
    timer.current = setInterval(() => setI((x) => (x >= frames.length - 1 ? x : x + 1)), 600);
    return () => void (timer.current && clearInterval(timer.current));
  }, [playing, frames.length]);
  useEffect(() => {
    if (i >= frames.length - 1) setPlaying(false);
  }, [i, frames.length]);
  const f = frames[i];
  const says =
    f.next > f.kg
      ? `Both sides made it. They go up to ${f.next} kg together.`
      : f.earned
        ? `Your right arm has earned ${f.earned} kg. NextSet holds it at ${f.kg} kg until your left catches up.`
        : f.rightFull && !f.leftFull
          ? "Your right arm is ready. Your left isn't yet."
          : `Both stay on ${f.kg} kg. ${f.left.reduce((a, b) => a + b, 0) < f.right.reduce((a, b) => a + b, 0) ? "Your left arm is behind, so it sets the pace." : "Your left arm has caught up."}`;
  const label = (reps: number[]) => `${reps.join(", ")} reps`;
  return (
    <div className="sides">
      <div className="lr-pair">
        <figure>
          <PlateRoll tone="left" fills={f.left.map((r) => r / 12)} value={f.kg} unit="kg" foot={label(f.left)} label={`Left arm: ${label(f.left)} at ${f.kg} kg`} />
          <figcaption>Left</figcaption>
        </figure>
        <figure>
          <PlateRoll tone="right" fills={f.right.map((r) => r / 12)} value={f.kg} unit="kg" foot={label(f.right)} label={`Right arm: ${label(f.right)} at ${f.kg} kg`} />
          <figcaption>Right</figcaption>
        </figure>
      </div>
      <p className="sides-says" aria-live="polite">
        {says}
      </p>
      <div className="scrub">
        <button
          className="btn small"
          onClick={() => {
            if (!playing && i >= frames.length - 1) setI(0);
            setPlaying(!playing);
          }}
        >
          {playing ? "Pause" : "Play 6 weeks"}
        </button>
        <input type="range" min={0} max={frames.length - 1} value={i} aria-label="Session" aria-valuetext={`Session ${i + 1} of ${frames.length}`} onChange={(e) => (setPlaying(false), setI(Number(e.target.value)))} style={{ "--at": `${(i / (frames.length - 1)) * 100}%` } as React.CSSProperties} />
        <span className="muted small">
          {i + 1} of {frames.length}
        </span>
      </div>
    </div>
  );
}
