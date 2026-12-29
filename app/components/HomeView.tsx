import Link from "next/link";
import type { ReactNode } from "react";
import { summarizeSets } from "@/lib/format";
import { headline, type HomeLift, type HomeRoutine, type Stuck } from "@/lib/home";
import { itemFills } from "@/lib/plate";
import type { StuckChoice } from "@/lib/process";
import type { ChangeRecord } from "@/lib/store";
import type { Units } from "@/lib/types";
import { ago, fullTime } from "@/lib/when";
import Plate from "./Plate";

/**
 * The home screen. Used by the real dashboard and by the public demo, so what
 * a visitor tries is what a lifter gets. Buttons are passed in, because the
 * dashboard's talk to Hevy and the demo's don't.
 */
export interface HomeSlots {
  approve(c: ChangeRecord): ReactNode;
  undo(c: ChangeRecord): ReactNode;
  redo(c: ChangeRecord): ReactNode;
  stuck(s: Stuck, choice: StuckChoice, label: string): ReactNode;
  rulesHref: ((routineId: string) => string) | null;
}

const STATUS: Record<ChangeRecord["status"], string> = {
  applied: "Updated in Hevy",
  applying: "Updating Hevy",
  pending: "Waiting for you",
  undone: "Undone",
  rejected: "Skipped",
  nochange: "Checked",
  error: "Error",
};

const plain = (t: string) => t.replace(/\s*\([^)]*\)$/, "");
const signed = (v: number, u: Units) => `${v > 0 ? "+" : "−"}${Math.abs(v)} ${u}`;

function Lift({ l, units, tone }: { l: HomeLift; units: Units; tone: "go" | "wait" }) {
  const full = l.fills.filter((f) => f >= 1).length;
  return (
    <div className="lift">
      <Plate fills={l.fills} tone={tone} label={l.to == null ? "Not logged yet" : `${full} of ${l.fills.length} sets at the target last time`} />
      <div>
        <div className="lift-name">
          {l.title}
          {l.side && <span className="side-tag">{l.side === "left" ? "Left" : "Right"}</span>}
        </div>
        <div className="muted small">
          {l.sets || "NextSet sets this after your next workout"}
          {l.load && `. Load ${l.load}`}
        </div>
      </div>
      <div className="lift-to">
        {l.to != null && (
          <>
            <b>
              {l.to} {units}
            </b>
            <span className={`small ${l.delta > 0 ? "up" : l.delta < 0 ? "down" : "muted"}`}>{l.delta ? signed(l.delta, units) : l.held ? "waiting for the other side" : "same as last time"}</span>
          </>
        )}
      </div>
      {l.why && l.to != null && <p className="muted small why">{l.why}</p>}
    </div>
  );
}

function RoutineStatus({ r, now, tz }: { r: HomeRoutine; now: number; tz: string }) {
  const text = r.status === "ready" ? "Ready in Hevy" : r.status === "waiting" ? "Waiting for your OK" : r.status === "undone" ? "Last update undone" : r.status === "new" ? "Waiting for its first workout" : "Off";
  return (
    <span className={`pill ${r.status === "ready" ? "applied" : r.status === "waiting" ? "pending" : ""}`}>
      {text}
      {r.lastAt && r.status !== "off" && <span className="muted">trained {ago(r.lastAt, now, tz)}</span>}
    </span>
  );
}

function ChangeBody({ c, units, slots, can }: { c: ChangeRecord; units: Units; slots: HomeSlots; can?: { undo?: boolean; redo?: boolean } }) {
  return (
    <div className="log-body">
      {[...c.items].sort((a, b) => Number(b.changed) - Number(a.changed)).map((i) => (
        <div className="log-line" key={`${i.index}:${i.templateId}`}>
          <Plate fills={c.kind ? itemFills({ ...i, done: [] }).map(() => 0) : itemFills(i)} label="" />
          <div>
            <b>{i.title}</b>
            {i.side && <span className="side-tag">{i.side === "left" ? "Left" : "Right"}</span>}
            {i.changed && (
              <div className="diff">
                <span className="from">{summarizeSets(i.before, units)}</span> <span className="to">{summarizeSets(i.after, units)}</span>
              </div>
            )}
            <div className="muted small">
              {i.reason}
              {i.load && ` Load ${i.load}.`}
            </div>
            {i.stall && <div className="stall">{i.stall}</div>}
          </div>
        </div>
      ))}
      <div className="actions">
        {c.status === "pending" && slots.approve(c)}
        {can?.redo && slots.redo(c)}
        {can?.undo && slots.undo(c)}
      </div>
    </div>
  );
}

export default function HomeView({ next, others, stuck, changes, undoable, redoable, units, setsUpdated, now, tz, slots, tools, below }: { next: HomeRoutine | null; others: HomeRoutine[]; stuck: Stuck[]; changes: ChangeRecord[]; undoable: Set<string>; redoable: Set<string>; units: Units; setsUpdated: number; now: number; tz: string; slots: HomeSlots; tools?: ReactNode; below?: ReactNode }) {
  const pending = changes.filter((c) => c.status === "pending");
  const rest = changes.filter((c) => c.status !== "pending" && c.error !== "redone");
  const ready = [next, ...others].filter((r) => r?.status === "ready").length;
  const title = pending.length ? `${pending.length === 1 ? "One change needs" : `${pending.length} changes need`} your OK` : ready ? "Your next workout is ready" : next ? "Now go and train" : "Pick a routine to start";
  const entry = (c: ChangeRecord, open: boolean) => (
    <details key={c.id} open={open}>
      <summary>
        <span style={{ minWidth: 0 }}>
          <span className={`pill ${c.status}`} style={{ marginRight: 12 }}>
            {STATUS[c.status]}
          </span>
          <span className="muted small" style={{ fontWeight: 450 }}>
            <time dateTime={c.createdAt}>{fullTime(c.createdAt, tz)}</time>
          </span>
          <span style={{ display: "block", marginTop: 2 }}>{c.kind ? c.workoutTitle : `${c.workoutTitle}: ${headline(c, units)}`}</span>
        </span>
      </summary>
      <ChangeBody c={c} units={units} slots={slots} can={{ undo: undoable.has(c.id), redo: redoable.has(c.id) }} />
    </details>
  );
  return (
    <>
      <div className="home-head">
        <div>
          <h1>{title}</h1>
          <p className="muted" style={{ margin: "10px 0 0" }}>
            {ready || rest.length ? (
              <>
                <b style={{ color: "var(--text)" }}>
                  {setsUpdated} {setsUpdated === 1 ? "set" : "sets"}
                </b>{" "}
                updated for you in the last 30 days
              </>
            ) : (
              "Start a workout from one of your routines in Hevy. When you save it, the next one shows up here."
            )}
          </p>
        </div>
        {tools}
      </div>

      <div className="stack">
        {pending.map((c) => (
          <div className="next" key={c.id}>
            <div className="next-head">
              <h2>{c.kind ? c.workoutTitle : c.routineTitle}</h2>
              <span className="pill pending">Waiting for you</span>
            </div>
            <ChangeBody c={c} units={units} slots={slots} />
          </div>
        ))}

        {stuck.map((s) => (
          <div className="stuck" key={s.key + s.routineId}>
            <h2>
              {plain(s.title)} is stuck at {s.kg} {units}
            </h2>
            <p className="small">
              {s.history.length > 1 ? `Your last ${s.history.length} sessions: ${s.history.map((h) => (h.kg === s.kg ? h.reps : `${h.reps} at ${h.kg} ${units}`)).join(", then ")}. ` : ""}What would you like to do?
            </p>
            <div className="actions" style={{ marginTop: 0 }}>
              {slots.stuck(s, "drop", "Drop back and build up")}
              {s.canWiden && slots.stuck(s, "range", "Use a wider rep range")}
              {slots.stuck(s, "keep", "Keep going")}
            </div>
          </div>
        ))}

        {next && (
          <section className="next" aria-label="Up next">
            <div className="next-head">
              <h2>{next.title}</h2>
              <RoutineStatus r={next} now={now} tz={tz} />
            </div>
            {next.lifts.map((l) => (
              <Lift key={l.key} l={l} units={units} tone={next.status === "waiting" ? "wait" : "go"} />
            ))}
            {slots.rulesHref && (
              <div className="actions">
                <Link className="btn small" href={slots.rulesHref(next.id)} prefetch={false}>
                  Rules and preview
                </Link>
              </div>
            )}
          </section>
        )}
      </div>

      {others.length > 0 && (
        <div className="others">
          {others.map((r) => (
            <div className="card" key={r.id}>
              <div className="row">
                <h3 style={{ margin: 0 }}>{r.title}</h3>
                {slots.rulesHref && (
                  <Link className="btn small ghost" href={slots.rulesHref(r.id)} prefetch={false} aria-label={`Rules for ${r.title}`}>
                    Rules
                  </Link>
                )}
              </div>
              <RoutineStatus r={r} now={now} tz={tz} />
              <div className="mini">
                {r.lifts.map((l) => (
                  <div key={l.key}>
                    <Plate fills={l.fills} tone={r.status === "off" ? "off" : r.status === "waiting" ? "wait" : "go"} label="" />
                    <span>
                      {plain(l.title)}
                      {l.side && <span className="side-tag">{l.side === "left" ? "Left" : "Right"}</span>}
                    </span>
                    {l.to != null && (
                      <b className={l.delta > 0 ? "up" : ""}>
                        {l.to} {units}
                      </b>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {below}

      {rest.length > 0 && (
        <section style={{ marginTop: 44 }}>
          <h2>What changed</h2>
          <div className="log">
            {rest.slice(0, 6).map((c, k) => entry(c, k === 0))}
            {rest.length > 6 && (
              <details>
                <summary>
                  <span className="muted">Older changes</span>
                </summary>
                <div className="log">{rest.slice(6).map((c) => entry(c, false))}</div>
              </details>
            )}
          </div>
        </section>
      )}
    </>
  );
}
