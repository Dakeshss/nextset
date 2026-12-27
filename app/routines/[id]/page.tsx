import Link from "next/link";
import { notFound } from "next/navigation";
import { saveRoutineRules } from "@/app/actions";
import { refreshRoutines } from "@/lib/process";
import { autoSides, resolveSide, SIDE_LABEL } from "@/lib/sides";
import { RULE_LABELS } from "@/lib/rules/guess";
import { requireUser } from "@/lib/session";
import { getRules } from "@/lib/store";
import type { RuleKind } from "@/lib/types";

export const dynamic = "force-dynamic";

const KINDS = Object.keys(RULE_LABELS) as RuleKind[];

export default async function RoutineRulesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  if (!sp.saved) await refreshRoutines(user.userId, undefined, 30_000).catch((e) => console.error("refreshRoutines", e));
  const rr = (await getRules(user.userId)).routines[id];
  if (!rr) notFound();
  const entries = Object.entries(rr.exercises).sort((a, b) => a[1].index - b[1].index);
  const auto = autoSides(entries.map(([, e]) => ({ exercise_template_id: e.templateId })));
  const u = user.units;

  return (
    <div className="narrow stack">
      <Link href="/dashboard" className="small">
        ← Dashboard
      </Link>
      <h1 style={{ fontSize: "2rem" }}>{rr.title}</h1>
      {sp.saved && <div className="notice ok">Saved. The new rules apply from your next workout.</div>}
      <p className="muted">
        Increments and rounding are in {u}. Only the fields the chosen rule uses matter; the rest are ignored.
      </p>
      <p className="muted small">
        Tracking one arm or leg at a time? Add the exercise twice in your Hevy routine: NextSet treats the first as left and the second as right, progresses each on its own reps, and shows the gap between them on the Progress page.
      </p>
      <form action={saveRoutineRules} className="stack">
        <input type="hidden" name="routineId" value={id} />
        <div className="card">
          <label className="check">
            <input type="checkbox" name="enabled" defaultChecked={rr.enabled} /> NextSet manages this routine
          </label>
        </div>
        {entries.map(([k, er]) => (
          <div className="card" key={k}>
            <div className="row">
              <b>
                {er.title}
                {resolveSide(er, auto) && <span className="side-tag">{SIDE_LABEL[resolveSide(er, auto)!]}</span>}
              </b>
              <span className="muted small">{er.state.fails ? `${er.state.fails} miss(es) in a row` : er.state.stage ? `stage ${er.state.stage + 1}` : ""}</span>
            </div>
            <div className="fields">
              <div>
                <label htmlFor={`${k}__kind`}>Rule</label>
                <select id={`${k}__kind`} name={`${k}__kind`} defaultValue={er.rule.kind}>
                  {KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {RULE_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label>Increment ({u})</label>
                <input type="number" step="0.25" min="0" name={`${k}__increment`} defaultValue={er.rule.increment} />
              </div>
              <div>
                <label>Round to ({u})</label>
                <input type="number" step="0.25" min="0.25" name={`${k}__roundStep`} defaultValue={er.rule.roundStep} />
              </div>
              <div>
                <label>Rep range low</label>
                <input type="number" min="1" name={`${k}__repMin`} defaultValue={er.rule.repMin} placeholder="from routine" />
              </div>
              <div>
                <label>Rep range high</label>
                <input type="number" min="1" name={`${k}__repMax`} defaultValue={er.rule.repMax} placeholder="from routine" />
              </div>
              <div>
                <label>Target reps</label>
                <input type="number" min="1" name={`${k}__targetReps`} defaultValue={er.rule.targetReps} placeholder="from routine" />
              </div>
              <div>
                <label>Target RPE</label>
                <input type="number" min="5" max="10" step="0.5" name={`${k}__targetRpe`} defaultValue={er.rule.targetRpe ?? 8} />
              </div>
              <div>
                <label>Back-off %</label>
                <input type="number" min="50" max="100" name={`${k}__backoffPct`} defaultValue={Math.round((er.rule.backoffPct ?? 0.9) * 100)} />
              </div>
              <div>
                <label>GZCLP tier</label>
                <select name={`${k}__tier`} defaultValue={er.rule.tier ?? "T1"}>
                  <option value="T1">T1</option>
                  <option value="T2">T2</option>
                </select>
              </div>
            </div>
            <div className="fields" style={{ marginTop: 12 }}>
              <div>
                <label htmlFor={`${k}__side`}>Single arm / leg</label>
                <select id={`${k}__side`} name={`${k}__side`} defaultValue={er.side ?? "auto"}>
                  <option value="auto">Auto{auto.get(er.index) ? ` (${SIDE_LABEL[auto.get(er.index)!].toLowerCase()})` : " (both sides)"}</option>
                  <option value="left">Left side</option>
                  <option value="right">Right side</option>
                  <option value="none">Both sides</option>
                </select>
              </div>
            </div>
            {resolveSide(er, auto) && (
              <label className="check" style={{ marginTop: 8 }}>
                <input type="hidden" name={`${k}__keepEvenShown`} value="1" />
                <input type="checkbox" name={`${k}__keepEven`} defaultChecked={er.keepEven !== false} /> <span className="small">Keep this side at the same weight as the other side</span>
              </label>
            )}
            <label className="check" style={{ marginTop: 12 }}>
              <input type="checkbox" name={`${k}__askFirst`} defaultChecked={!!er.rule.askFirst} /> <span className="small">Ask me first for this exercise</span>
            </label>
          </div>
        ))}
        <button className="btn primary big" type="submit">
          Save rules
        </button>
      </form>
    </div>
  );
}
