import Plate from "@/app/components/Plate";
import { summarizeSets } from "@/lib/format";
import { fillsFor, goalReps } from "@/lib/plate";
import { GAP_NOISE, type ExerciseProgress, type Outcome, type ProgressSummary, type SidePair } from "@/lib/progress";
import { RULE_LABELS } from "@/lib/rules/guess";
import type { Units } from "@/lib/types";
import { fmt, toUnit } from "@/lib/units";
import { shortDay } from "@/lib/when";

const OUTCOME: Record<Outcome, { label: string; mark: string; cls: string }> = {
  hit: { label: "Hit: weight went up", mark: "✓", cls: "o-hit" },
  reps: { label: "Hit: more reps than last time", mark: "+", cls: "o-hit" },
  held: { label: "Same as last time", mark: "–", cls: "o-held" },
  missed: { label: "Missed target", mark: "✗", cls: "o-missed" },
  deload: { label: "Deload", mark: "↓", cls: "o-deload" },
  break: { label: "Eased back", mark: "↺", cls: "o-held" },
};

/** An estimate, to the nearest half: "24.5 kg". */
const about = (kg: number | null, units: Units) => (kg == null ? "none yet" : `${Math.round(toUnit(kg, units) * 2) / 2} ${units}`);

function Sparkline({ ex, units }: { ex: ExerciseProgress; units: Units }) {
  const pts = [ex.startKg, ...ex.sessions.map((s) => s.afterKg)].filter((v): v is number => v != null).map((kg) => toUnit(kg, units));
  if (pts.length < 2) return null;
  const W = 300, H = 64, pad = 6, left = 44;
  const lo = Math.min(...pts), hi = Math.max(...pts);
  const span = hi - lo || 1;
  const x = (i: number) => left + (i * (W - left - pad)) / (pts.length - 1);
  const y = (v: number) => H - pad - ((v - lo) / span) * (H - 2 * pad);
  const d = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Target weight from ${fmt(ex.startKg, units)} to ${fmt(ex.currentKg, units)}`}>
      <path d={d} fill="none" stroke="var(--go)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(pts.length - 1)} cy={y(pts.at(-1)!)} r="3.5" fill="var(--go)" />
      {hi !== lo && <text x={left - 8} y={y(lo) + 3} fontSize="10" fill="var(--muted)" textAnchor="end">{`${Number(lo.toFixed(1))}`}</text>}
      <text x={left - 8} y={y(hi) + 3} fontSize="10" fill="var(--muted)" textAnchor="end">{`${Number(hi.toFixed(1))} ${units}`}</text>
      <line x1={left - 3} x2={left - 3} y1={pad} y2={H - pad} stroke="var(--line)" />
    </svg>
  );
}

function ExerciseCard({ ex, units, tz }: { ex: ExerciseProgress; units: Units; tz: string }) {
  const day = (iso: string) => shortDay(iso, tz);
  const gained = ex.startKg != null && ex.currentKg != null ? ex.currentKg - ex.startKg : null;
  const first = ex.sessions[0]?.date;
  const recent = ex.sessions.slice(-12);
  return (
    <div className="card">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div>
          <h3 style={{ margin: 0 }}>
            {ex.title}
            {ex.side && <span className="side-tag">{ex.side === "left" ? "Left" : "Right"}</span>}
          </h3>
          <div className="muted small">
            {RULE_LABELS[ex.ruleKind]}. Next: {summarizeSets(ex.current, units)}
          </div>
        </div>
        <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
          <div className="stat" style={{ fontSize: "1.5rem" }}>{Math.round(ex.hitRate * 100)}%</div>
          <div className="muted small">
            hit {ex.hits} of {ex.total}
          </div>
        </div>
      </div>

      <div className="prog-row">
        <Sparkline ex={ex} units={units} />
        <div className="prog-facts">
          {gained != null && (
            <div>
              <b className={gained > 0 ? "up" : gained < 0 ? "down" : ""}>{gained > 0 ? "+" : ""}{fmt(Math.abs(gained) < 0.01 ? 0 : gained, units)}</b>
              <span className="muted small"> since {first ? day(first) : "start"}</span>
            </div>
          )}
          {ex.streak > 1 && <div className="small">{ex.streak} hits in a row</div>}
          {ex.bestE1rmKg != null && <div className="muted small">Best estimated 1RM: {fmt(Math.round(ex.bestE1rmKg * 2) / 2, units)}</div>}
        </div>
      </div>

      <div className="chips" aria-label="Recent sessions, oldest first">
        {recent.map((s) => (
          <span key={s.changeId} className={`chip ${OUTCOME[s.outcome].cls}${s.undone ? " undone" : ""}`} title={`${day(s.date)}: ${OUTCOME[s.outcome].label}. ${s.reason}`}>
            {OUTCOME[s.outcome].mark}
          </span>
        ))}
      </div>
      {ex.lastStall && <div className="stall">{ex.lastStall}</div>}

      <details className="sessions">
        <summary className="small">{ex.total === 1 ? "1 session" : `All ${ex.total} sessions`}</summary>
        <table className="rules small">
          <thead>
            <tr>
              <th>Date</th>
              <th>You did</th>
              <th>Result</th>
              <th>Next target</th>
            </tr>
          </thead>
          <tbody>
            {[...ex.sessions].reverse().map((s) => (
              <tr key={s.changeId}>
                <td>{day(s.date)}</td>
                <td>{s.done?.length ? `${s.done.map((d) => d.reps).join(", ")} @ ${fmt(s.done[0].weight_kg, units)}` : <span className="muted">not recorded</span>}</td>
                <td>
                  <span className={`chip ${OUTCOME[s.outcome].cls}`}>{OUTCOME[s.outcome].mark}</span> {OUTCOME[s.outcome].label.replace(/^Hit: /, "")}
                  {s.undone && <span className="muted"> (undone)</span>}
                </td>
                <td className="muted">{summarizeSets(s.after, units)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Both sides' estimated strength over time: watch the lines meet. */
function PairTrend({ p, units, tz }: { p: SidePair; units: Units; tz: string }) {
  const day = (iso: string) => shortDay(iso, tz);
  if (p.trend.length < 2) return null;
  const pts = p.trend.map((t) => ({ ...t, l: toUnit(t.leftKg, units), r: toUnit(t.rightKg, units) }));
  const W = 400, H = 116, top = 10, bottom = 22, left = 34, right = 46;
  const all = pts.flatMap((t) => [t.l, t.r]);
  const lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  const x = (i: number) => left + (i * (W - left - right)) / (pts.length - 1);
  const y = (v: number) => H - bottom - ((v - lo) / span) * (H - top - bottom);
  const line = (k: "l" | "r") => pts.map((t, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(t[k]).toFixed(1)}`).join(" ");
  const n = (v: number) => `${Number((Math.round(v * 2) / 2).toFixed(1))}`;
  const last = pts.at(-1)!;
  // Keep the two end labels apart when the lines finish close together.
  const near = Math.abs(y(last.l) - y(last.r)) < 13;
  const mid = (y(last.l) + y(last.r)) / 2;
  const labelY = (k: "l" | "r") => (near ? mid + ((k === "l") === last.l < last.r ? 7 : -7) : y(last[k])) + 4;
  const slot = (W - left - right) / (pts.length - 1);
  return (
    <svg className="lr-trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Estimated 1RM over ${pts.length} sessions. Left ${n(pts[0].l)} to ${n(last.l)} ${units}, right ${n(pts[0].r)} to ${n(last.r)} ${units}.`}>
      {[lo, hi].map((v, i) => (hi === lo && i ? null : (
        <g key={i}>
          <line x1={left} x2={W - right} y1={y(v)} y2={y(v)} stroke="var(--line)" />
          <text x={left - 8} y={y(v) + 4} textAnchor="end">{n(v)}</text>
        </g>
      )))}
      <text x={left} y={H - 4}>{day(pts[0].date)}</text>
      <text x={W - right} y={H - 4} textAnchor="end">{day(last.date)}</text>
      {(["r", "l"] as const).map((k) => (
        <g key={k}>
          <path d={line(k)} fill="none" stroke={`var(--side-${k})`} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(pts.length - 1)} cy={y(last[k])} r="4" fill={`var(--side-${k})`} stroke="var(--panel)" strokeWidth="2" />
          <text x={W - right + 10} y={labelY(k)} className="end">{k === "l" ? "Left" : "Right"}</text>
        </g>
      ))}
      {pts.map((t, i) => (
        <g key={i} className="hot">
          <rect x={x(i) - slot / 2} y={0} width={slot} height={H} fill="transparent" />
          <line x1={x(i)} x2={x(i)} y1={top} y2={H - bottom} stroke="var(--muted)" />
          <title>{`${day(t.date)}: left ${n(t.l)} ${units}, right ${n(t.r)} ${units}, gap ${Math.round(t.gap * 100)}%`}</title>
        </g>
      ))}
    </svg>
  );
}

function gapLine(p: SidePair, tz: string): string | null {
  const day = (iso: string) => shortDay(iso, tz);
  if (p.gapChange == null) return null;
  const from = Math.round(p.trend[0].gap * 100), to = Math.round(p.trend.at(-1)!.gap * 100);
  if (from === to || Math.abs(p.gapChange) < GAP_NOISE) return `Gap steady at about ${to}% since ${day(p.trend[0].date)}.`;
  return `Gap ${p.gapChange < 0 ? "closing" : "growing"}: ${from}% on ${day(p.trend[0].date)}, ${to}% now.`;
}

function PairCard({ p, units, tz }: { p: SidePair; units: Units; tz: string }) {
  const day = (iso: string) => shortDay(iso, tz);
  const pct = Math.round(p.gap * 100);
  const plate = (k: "left" | "right", ex: ExerciseProgress, kg: number | null) => {
    const last = ex.sessions.at(-1);
    return (
      <figure>
        <Plate tone={k} fills={last ? fillsFor(last.done ?? [], last.before, { kind: ex.ruleKind, repMax: goalReps(last.reason), targetReps: goalReps(last.reason) }) : [0]} value={kg == null ? "?" : Math.round(toUnit(kg, units) * 2) / 2} unit={units} label={`${k === "left" ? "Left" : "Right"}: estimated best ${about(kg, units)}`} />
        <figcaption>{k === "left" ? "Left" : "Right"}</figcaption>
      </figure>
    );
  };
  const change = gapLine(p, tz);
  return (
    <div className="card">
      <div className="row">
        <h3 style={{ margin: 0 }}>{p.title}</h3>
        <span className={pct >= 10 ? "down small" : "muted small"} style={{ whiteSpace: "nowrap" }}>{p.weaker ? `${p.weaker === "left" ? "Left" : "Right"} ${pct}% behind` : "Even"}</span>
      </div>
      <div className="pair-grid">
        <div className="lr-pair">
          {plate("left", p.left, p.leftKg)}
          {plate("right", p.right, p.rightKg)}
        </div>
        <div>
          <PairTrend p={p} units={units} tz={tz} />
          {change && <div className="small">{change}</div>}
        </div>
      </div>
      {p.plan && (
        <div className="lr-plan small">
          <b>What NextSet is doing</b>
          <div>{p.plan}</div>
        </div>
      )}
      <div className="muted small" style={{ marginTop: 8 }}>
        The number on each plate is your estimated best single from your latest sets. The rim shows how full those sets were. Hit rate: left {Math.round(p.left.hitRate * 100)}%, right {Math.round(p.right.hitRate * 100)}%.
        {pct >= 10 && " A gap over 10% is worth closing: start each session with the weaker side and match its reps on the other."}
      </div>
      {p.trend.length > 1 && (
        <details className="sessions">
          <summary className="small">Left and right, session by session</summary>
          <table className="rules small">
            <thead>
              <tr>
                <th>Date</th>
                <th>Left</th>
                <th>Right</th>
                <th>Gap</th>
              </tr>
            </thead>
            <tbody>
              {[...p.trend].reverse().map((t) => (
                <tr key={t.date}>
                  <td>{day(t.date)}</td>
                  <td>{about(t.leftKg, units)}</td>
                  <td>{about(t.rightKg, units)}</td>
                  <td>{Math.round(t.gap * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

export default function ProgressView({ summary, units, tz }: { summary: ProgressSummary; units: Units; tz: string }) {
  if (summary.exercises.length === 0) {
    return <div className="card muted">Nothing here yet. Save a workout from one of your routines in Hevy and your progress shows up.</div>;
  }
  return (
    <div className="stack">
      <div className="prog-top">
        <div>
          <div className="stat">{Math.round(summary.hitRate * 100)}%</div>
          <div className="muted small">
            of sessions beat the last one ({summary.hits} of {summary.sessions})
          </div>
        </div>
        <div>
          <div className="stat">
            {summary.progressing} of {summary.exercises.length}
          </div>
          <div className="muted small">exercises heavier than when you started</div>
        </div>
        <div>
          <div className="stat">{summary.workouts}</div>
          <div className="muted small">workouts tracked</div>
        </div>
      </div>
      <div className="legend small muted">
        {(Object.keys(OUTCOME) as Outcome[]).filter((o) => o !== "break" || summary.exercises.some((e) => e.sessions.some((x) => x.outcome === "break"))).map((o) => (
          <span key={o}>
            <span className={`chip ${OUTCOME[o].cls}`}>{OUTCOME[o].mark}</span> {OUTCOME[o].label}
          </span>
        ))}
      </div>
      {summary.pairs.length > 0 && (
        <>
          <h2 style={{ marginTop: 36 }}>Left and right</h2>
          {summary.pairs.map((p) => (
            <PairCard key={p.templateId} p={p} units={units} tz={tz} />
          ))}
        </>
      )}
      <h2 style={{ marginTop: summary.pairs.length ? 36 : 24 }}>Every exercise</h2>
      {summary.exercises.map((ex) => (
        <ExerciseCard key={ex.key} ex={ex} units={units} tz={tz} />
      ))}
    </div>
  );
}
