"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ProgressView from "@/app/(app)/progress/ProgressView";
import { demoAnswer, demoLifts, demoRules, demoUndo, demoWorld, finishNext } from "@/lib/demo";
import { setsUpdated } from "@/lib/edits";
import { homeModel } from "@/lib/home";
import { myLifts } from "@/lib/lifts";
import { summarize } from "@/lib/progress";
import { validTz } from "@/lib/when";
import HomeView from "./HomeView";
import LiftsView from "./LiftsView";

type Tab = "home" | "lifts" | "progress";
const TABS: Array<[Tab, string]> = [["home", "Home"], ["lifts", "Lifts"], ["progress", "Progress"]];

/**
 * The whole app with a made-up lifter, for anyone who wants to look before
 * they connect. Same screens and same rules engine as the real thing; it all
 * runs in the visitor's browser.
 */
export default function DemoApp() {
  const [world, setWorld] = useState(() => demoWorld());
  const [tab, setTab] = useState<Tab>("home");
  const [saved, setSaved] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const changes = useMemo(() => world.changes.slice(0, 12), [world]);
  // Built with fixed dates (this page is ready-made), then moved to end yesterday, in the visitor's time zone.
  const [clock, setClock] = useState<{ now: number; tz: string } | null>(null);
  const now = Math.max(clock?.now ?? 0, Date.parse(world.changes[0].createdAt));
  const tz = clock?.tz ?? "UTC";
  const model = useMemo(() => homeModel(demoRules(world), world.changes, "kg"), [world]);
  const lifts = useMemo(() => myLifts(demoLifts(world), demoRules(world), world.changes, { units: "kg" }, now), [world, now]);
  const summary = useMemo(() => summarize([...world.changes].reverse(), "kg"), [world]);
  // Only the newest change to each routine can be undone, like the real one.
  const undoable = useMemo(() => new Set(changes.filter((c) => c.status === "applied" && world.changes.find((x) => x.routineId === c.routineId)?.id === c.id).map((c) => c.id)), [changes, world]);

  useEffect(() => {
    const at = TABS.find(([t]) => t !== "home" && window.location.hash === `#${t}`);
    if (at) setTab(at[0]);
    setClock({ now: Date.now(), tz: validTz(Intl.DateTimeFormat().resolvedOptions().timeZone) });
    setWorld(demoWorld(new Date()));
  }, []);

  const show = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, "", t === "home" ? window.location.pathname : `#${t}`);
    top.current?.scrollIntoView({ block: "start" });
  };
  const finish = () => {
    const r = finishNext(world);
    setWorld(r.world);
    setSaved(r.title);
  };

  return (
    <div className="wrap demo" ref={top}>
      <div className="demo-bar">
        <div role="tablist" aria-label="Demo screens" className="sim-tabs">
          {TABS.map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => show(t)}>
              {label}
            </button>
          ))}
        </div>
        <span className="muted small">Made-up lifter, real rules engine</span>
      </div>
      {tab === "home" ? (
        <>
          <div aria-live="polite">{saved && <div className="notice ok" key={world.changes[0].id}>{saved} saved. The next one is already updated.</div>}</div>
          <HomeView
            {...model}
            changes={changes}
            undoable={undoable}
            redoable={new Set()}
            units="kg"
            setsUpdated={setsUpdated(world.changes, now - 30 * 864e5)}
            now={now}
            tz={tz}
            tools={
              <button className="btn primary big" onClick={finish}>
                Finish the next workout
              </button>
            }
            slots={{
              rulesHref: null,
              approve: () => null,
              redo: () => null,
              undo: (c) => (
                <button className="btn small" onClick={() => (setSaved(null), setWorld(demoUndo(world, c.id)))}>
                  Undo
                </button>
              ),
              stuck: (s, choice, label) => (
                <button className="btn small" onClick={() => (setSaved(null), setWorld(demoAnswer(world, choice)))}>
                  {label}
                </button>
              ),
            }}
          />
        </>
      ) : tab === "lifts" ? (
        <div className="narrow">
          <h1>My lifts</h1>
          <p className="muted" style={{ marginBottom: 24 }}>What to do next on every lift, from a routine or not. The incline press, crunch and pull ups are from a hotel gym, with no routine.</p>
          <LiftsView lifts={lifts} units="kg" now={now} tz={tz} demo />
        </div>
      ) : (
        <>
          <h1>Progress</h1>
          <ProgressView summary={summary} units="kg" tz={tz} />
        </>
      )}
    </div>
  );
}
