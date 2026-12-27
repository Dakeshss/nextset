import { summarizeSets } from "@/lib/format";
import type { ExerciseProgress, Outcome, ProgressSummary, SidePair } from "@/lib/progress";
import { RULE_LABELS } from "@/lib/rules/guess";
import type { Units } from "@/lib/types";
import { fmt, toUnit } from "@/lib/units";

const OUTCOME: Record<Outcome, { label: string; mark: string; cls: string }> = {
  hit: { label: "Hit: weight went up", mark: "✓", cls: "o-hit" },
  reps: { label: "Hit: more reps than last time", mark: "+", cls: "o-hit" },
  held: { label: "Same as last time", mark: "–", cls: "o-held" },
  missed: { label: "Missed target", mark: "✗", cls: "o-missed" },
  deload: { label: "Deload", mark: "↓", cls: "o-deload" },
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short" });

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
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(pts.length - 1)} cy={y(pts.at(-1)!)} r="3.5" fill="var(--accent)" />
      {hi !== lo && <text x={left - 8} y={y(lo) + 3} fontSize="10" fill="var(--muted)" textAnchor="end">{`${Number(lo.toFixed(1))}`}</text>}
      <text x={left - 8} y={y(hi) + 3} fontSize="10" fill="var(--muted)" textAnchor="end">{`${Number(hi.toFixed(1))} ${units}`}</text>
      <line x1={left - 3} x2={left - 3} y1={pad} y2={H - pad} stroke="var(--line)" />
    </svg>
  );
}

function ExerciseCard({ ex, units }: { ex: ExerciseProgress; units: Units }) {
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
            {RULE_LABELS[ex.ruleKind]} · next: {summarizeSets(ex.current, units)}
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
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
          {ex.streak > 1 && <div className="small">🔥 {ex.streak} hits in a row</div>}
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
      {ex.lastStall && <div className="stall">⚠ {ex.lastStall}</div>}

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
                <td>{s.done?.length ? `${s.done.map((d) => d.reps).join(", ")} @ ${fmt(s.done[0].weight_kg, units)}` : <span className="muted">—</span>}</td>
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

function PairCard({ p, units }: { p: SidePair; units: Units }) {
  const hi = Math.max(p.leftKg ?? 0, p.rightKg ?? 0) || 1;
  const pct = Math.round(p.gap * 100);
  const row = (label: string, kg: number | null) => (
    <div className="lr-row small">
      <span>{label}</span>
      <div className="lr-bar">
        <span style={{ width: `${((kg ?? 0) / hi) * 100}%` }} />
      </div>
      <span style={{ textAlign: "right" }}>{fmt(kg == null ? null : Math.round(kg * 2) / 2, units)}</span>
    </div>
  );
  return (
    <div className="card">
      <div className="row">
        <h3 style={{ margin: 0 }}>{p.title}</h3>
        <span className={pct >= 10 ? "down small" : "muted small"}>{p.weaker ? `${p.weaker === "left" ? "Left" : "Right"} ${pct}% weaker` : "Even"}</span>
      </div>
      <div className="lr">
        {row("Left", p.leftKg)}
        {row("Right", p.rightKg)}
      </div>
      <div className="muted small" style={{ marginTop: 8 }}>
        Estimated 1RM from your latest sets. Hit rate: left {Math.round(p.left.hitRate * 100)}%, right {Math.round(p.right.hitRate * 100)}%.
        {pct >= 10 && " A gap over 10% is worth closing: start each session with the weaker side and match its reps on the other."}
      </div>
    </div>
  );
}

export default function ProgressView({ summary, units }: { summary: ProgressSummary; units: Units }) {
  if (summary.exercises.length === 0) {
    return <div className="card muted">No sessions yet. Save a workout from a managed routine in Hevy and your progress shows up here.</div>;
  }
  return (
    <div className="stack">
      <div className="grid3">
        <div className="card">
          <div className="stat">{Math.round(summary.hitRate * 100)}%</div>
          <div className="muted small">
            of sessions beat the last one ({summary.hits} of {summary.sessions})
          </div>
        </div>
        <div className="card">
          <div className="stat">{summary.progressing}</div>
          <div className="muted small">
            of {summary.exercises.length} exercises heavier than when you started
          </div>
        </div>
        <div className="card">
          <div className="stat">{summary.workouts}</div>
          <div className="muted small">workouts tracked</div>
        </div>
      </div>
      <div className="legend small muted">
        {(Object.keys(OUTCOME) as Outcome[]).map((o) => (
          <span key={o}>
            <span className={`chip ${OUTCOME[o].cls}`}>{OUTCOME[o].mark}</span> {OUTCOME[o].label}
          </span>
        ))}
      </div>
      {summary.pairs.length > 0 && (
        <>
          <h2 style={{ margin: "8px 0 0" }}>Left vs right</h2>
          {summary.pairs.map((p) => (
            <PairCard key={p.templateId} p={p} units={units} />
          ))}
          <h2 style={{ margin: "8px 0 0" }}>Every exercise</h2>
        </>
      )}
      {summary.exercises.map((ex) => (
        <ExerciseCard key={ex.key} ex={ex} units={units} />
      ))}
    </div>
  );
}
