"use client";

import { useEffect, useRef, useState } from "react";
import StackPhoto from "../StackPhoto";

const STACK = Array.from({ length: 12 }, (_, i) => 5 + i * 7);
/** Plates whose label sits behind the cord or the pin. */
const HIDDEN = [2, 3, 4, 5];

/** A weight stack being read: labels found one by one, then the hidden ones worked out from the pattern. */
export default function StackDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);
  const total = STACK.length + 2;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setN(total);
      return;
    }
    let timer = 0;
    const seen = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        seen.disconnect();
        timer = window.setInterval(() => setN((x) => (x >= total ? (clearInterval(timer), x) : x + 1)), 130);
      },
      { threshold: 0.6 },
    );
    seen.observe(el);
    return () => {
      seen.disconnect();
      clearInterval(timer);
    };
  }, [total]);

  const done = n >= total;
  return (
    <div className="stackdemo">
      <div ref={ref} className="rack" role="img" aria-label={`A weight stack from 5 to ${STACK.at(-1)} kg. The labels for 19, 26, 33 and 40 kg are behind the pin's cord, so NextSet fills them in from the pattern.`}>
        <div className="rods" aria-hidden="true" />
        {STACK.map((v, i) => {
          const hidden = HIDDEN.includes(i);
          return (
            <div key={v} className="rack-plate" aria-hidden="true">
              <span className={`rack-label ${hidden ? "hidden" : n > i ? "seen" : ""}`}>{v}</span>
              <i />
              <span className={`rack-read ${hidden ? (done ? "guess" : "") : n > i ? "seen" : ""}`}>{v}</span>
            </div>
          );
        })}
        <svg className="rack-cord" width="120" height="280" viewBox="0 0 120 280" aria-hidden="true">
          <path d="M-22 0 C -30 62 -16 92 14 108 C 34 120 27 150 26 172 C 25 206 36 236 60 247" />
          <circle cx="60" cy="247" r="13" />
        </svg>
      </div>
      <StackPhoto units="kg" label="Try it with a photo of your own" />
    </div>
  );
}
