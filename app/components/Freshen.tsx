"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

/**
 * Home appears at once with what NextSet already knows. This checks Hevy behind it and
 * redraws the page if something is new. It checks again when you come back to a tab or
 * installed app that was left open, which is how most people return after a workout.
 */
export default function Freshen() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [redrawing, redraw] = useTransition();
  const [failed, setFailed] = useState(false);
  const last = useRef(0);

  const check = useCallback(async () => {
    last.current = Date.now();
    setChecking(true);
    try {
      const r = await fetch("/api/fresh", { method: "POST" });
      const out = r.ok ? await r.json() : null;
      setFailed(!out || out.failed);
      if (out?.changed || r.status === 401) redraw(() => router.refresh());
    } catch {
      setFailed(true);
    }
    setChecking(false);
  }, [router]);

  useEffect(() => {
    check();
    const back = () => document.visibilityState === "visible" && Date.now() - last.current > 60_000 && check();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [check]);

  const busy = checking || redrawing;
  return (
    <span className="fresh small muted" role="status" aria-busy={busy}>
      {busy ? "Checking Hevy" : failed ? "Couldn't reach Hevy just now" : "Up to date with Hevy"}
    </span>
  );
}
