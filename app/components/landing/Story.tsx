"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Plate from "../Plate";

const STEPS = [
  { t: "Train like you always do", d: "Log your sets in Hevy and save the workout. There's nothing to open and nothing to press." },
  { t: "NextSet does the thinking", d: "Each set fills its piece of the plate. When the whole rim is full, you've earned more weight." },
  { t: "It's waiting in Hevy", d: "The new weights are already in your routine, with a note saying why. A green dot beside its name means it's ready." },
];
const Tick = () => (
  <svg viewBox="0 0 16 16" width="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m3.500 8.500 3 3 6-7" />
  </svg>
);
const REPS = [12, 12, 12];
const OTHER = [10, 9, 8];
const NOTE = "NextSet: Did 12, 12, 12 at 60 kg (range 8-12). Top of the range on every set. Next: 62.5 kg, aim for 8-12 reps. Load 20 + 1.25 a side.";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** 0 to 1 as `p` moves from a to b. */
const part = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * One workout, start to finish, driven by scrolling: forwards and back. At
 * the end the big plate shrinks into the green dot NextSet leaves in Hevy.
 */
export default function Story() {
  const ref = useRef<HTMLElement>(null);
  const [p, setP] = useState(0);
  const [still, setStill] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) {
      setStill(true);
      setP(1);
      return;
    }
    let raf = 0;
    let at = 0;
    // Glide towards the scroll position, so a mouse wheel's jumps come out smooth.
    const read = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const to = clamp(-r.top / Math.max(1, r.height - window.innerHeight));
      at = Math.abs(to - at) < 0.0008 ? to : at + (to - at) * 0.2;
      setP(at);
      if (at !== to) raf = requestAnimationFrame(read);
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, []);

  const step = p < 0.3 ? 0 : p < 0.64 ? 1 : 2;
  const ticks = REPS.map((_, i) => p > 0.05 + i * 0.065);
  const appear = smooth(part(p, 0.26, 0.36));
  const fills = REPS.map((_, i) => part(p, 0.36 + i * 0.055, 0.42 + i * 0.055));
  const lifted = smooth(part(p, 0.55, 0.62));
  const kg = Math.round((60 + 2.5 * lifted) * 2) / 2;
  const shrink = smooth(part(p, 0.64, 0.76));
  const open = part(p, 0.68, 0.76);
  const dot = part(shrink, 0.93, 1);
  const typed = Math.round(NOTE.length * part(p, 0.8, 0.96));
  // Big in the middle of the screen, then down to the dot beside the routine's name.
  const size = 218 + (15 - 218) * shrink;
  const x = 41 + (112 - 41) * shrink;
  const y = 128 + (31 - 128) * shrink;

  return (
    <section ref={ref} className={`story ${still ? "still" : ""}`} aria-label="How one workout goes">
      <div className="story-pin">
        <div className="wrap story-grid">
          <ol className="story-steps" style={{ "--p": p } as CSSProperties}>
            {STEPS.map((s, i) => (
              <li key={s.t} className={i === step ? "on" : ""}>
                <h2>{s.t}</h2>
                <p>{s.d}</p>
              </li>
            ))}
          </ol>
          <div className="phone" aria-hidden="true">
            <div className="phone-log" style={{ opacity: 1 - appear * 0.9 - open, transform: `scale(${1 - appear * 0.04})` }}>
              <div className="phone-title">Push A</div>
              <div className="phone-ex">Bench Press (Barbell)</div>
              {REPS.map((r, i) => (
                <div key={i} className={`phone-set ${ticks[i] ? "done" : ""}`}>
                  <span>{i + 1}</span>
                  <span>60 kg</span>
                  <span>{ticks[i] ? r : "8-12"}</span>
                  <i>
                    <Tick />
                  </i>
                </div>
              ))}
              <div className="phone-ex">Overhead Press (Barbell)</div>
              {OTHER.map((r, i) => (
                <div key={i} className={`phone-set ${p > 0.2 ? "done" : ""}`}>
                  <span>{i + 1}</span>
                  <span>40 kg</span>
                  <span>{p > 0.2 ? r : "8-12"}</span>
                  <i>
                    <Tick />
                  </i>
                </div>
              ))}
              <div className={`phone-finish ${p > 0.23 ? "on" : ""}`}>{p > 0.23 ? "Workout saved" : "Finish"}</div>
            </div>
            <div className="phone-next" style={{ opacity: open }}>
              <div className="phone-title">Push A</div>
              <div className="phone-ex">Bench Press (Barbell)</div>
              <div className="note">{NOTE.slice(0, typed) || "\u00a0"}</div>
              {REPS.map((_, i) => {
                const hit = p > 0.77 + i * 0.03;
                return (
                  <div key={i} className="phone-set up-next">
                    <span>{i + 1}</span>
                    <span>
                      <s className={hit ? "on" : ""}>60</s> <b className={hit ? "on" : ""}>62.5 kg</b>
                    </span>
                    <span>8-12</span>
                  </div>
                );
              })}
              <div className="phone-ex">Overhead Press (Barbell)</div>
              <div className="note short">NextSet: Did 10, 9, 8 at 40 kg (range 8-12), 2 reps up on last time. Same weight next time.</div>
            </div>
            <div className="phone-dot" style={{ opacity: dot, transform: `translate(${x + 0.5}px, ${y + 0.5}px)` }} />
            <div className="phone-plate" style={{ opacity: appear * (1 - dot), width: size, transform: `translate(${x}px, ${y}px) scale(${0.7 + 0.3 * appear})` }}>
              <Plate fills={fills} value={shrink > 0.45 ? undefined : kg} unit="kg" foot="8 to 12 reps" label="" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
