import Link from "next/link";
import { notFound } from "next/navigation";
import { saveRoutineRules } from "@/app/actions";
import StackPhoto from "@/app/components/StackPhoto";
import Submit from "@/app/components/Submit";
import { previewRoutine, refreshRoutines } from "@/lib/process";
import { summarizeSets } from "@/lib/format";
import { autoSides, resolveSide, SIDE_LABEL } from "@/lib/sides";
import { RULE_LABELS } from "@/lib/rules/guess";
import { toUnit } from "@/lib/units";
import { requireUser } from "@/lib/session";
import { getRules } from "@/lib/store";
import type { RuleKind } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rules, NextSet" };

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
  // Preview only on request: it reads the latest workout from Hevy.
  let preview: Awaited<ReturnType<typeof previewRoutine>> | "failed" = null;
  if (sp.preview) preview = await previewRoutine(user.userId, id).catch((e) => (console.error("preview", e), "failed" as const));

  return (
    <div className="narrow stack">
      <Link href="/dashboard" className="small">
        Back to Home
      </Link>
      <h1>{rr.title}</h1>
      {sp.saved && <div className="notice ok">Saved. {sp.reps === "written" ? "The new reps are in your Hevy routine, ready for your next workout." : "The new rules apply from your next workout."}</div>}
      {sp.reps === "failed" && <div className="notice err">Hevy didn&apos;t take the new rep range, so those lifts keep the rule they had. Everything else is saved. Try again in a minute.</div>}
      <p className="muted">
        Increments and rounding are in {u}. Each exercise shows only the settings its rule uses.
      </p>
      <p className="muted small">
        Working one arm or leg at a time? Add the exercise twice in your Hevy routine: NextSet treats the first as left and the second as right, progresses each on its own reps, and shows the gap between them on the Progress page.
      </p>
      <div className="card">
        <div className="row">
          <div>
            <b>Preview</b>
            <div className="muted small">What NextSet would write into this routine from your last workout, without changing anything.</div>
          </div>
          <Link className="btn small" href={`/routines/${id}?preview=1#preview`}>
            {sp.preview ? "Refresh preview" : "Show preview"}
          </Link>
        </div>
        {sp.preview && (
          <div id="preview" style={{ marginTop: 12 }}>
            {preview === "failed" && <div className="notice err">Couldn&apos;t read your last workout from Hevy just now. Try again in a minute.</div>}
            {preview && preview !== "failed" && !preview.workout && <div className="muted small">No recent workout started from this routine yet. Log one in Hevy, then preview.</div>}
            {preview && preview !== "failed" && preview.workout && (
              <>
                <div className="muted small" style={{ marginBottom: 8 }}>
                  From &quot;{preview.workout.title}&quot;.{" "}
                  {preview.written === "pending"
                    ? "NextSet already processed this workout. The changes are waiting for your OK on Home:"
                    : preview.written === "nochange"
                      ? "NextSet already processed this workout. No weights changed:"
                      : preview.written
                        ? "NextSet already processed this workout. This is what it wrote:"
                        : "If it were processed now:"}
                </div>
                {preview.items.map((it) => (
                  <div key={`${it.index}:${it.templateId}`} className="preview-item">
                    <b>
                      {it.title}
                      {it.side && <span className="side-tag">{it.side === "left" ? "Left" : "Right"}</span>}
                    </b>
                    {it.changed ? (
                      <div className="diff small">
                        <span className="was">{summarizeSets(it.before, u)}</span> <span className="now">{summarizeSets(it.after, u)}</span>
                      </div>
                    ) : (
                      <div className="muted small">No change</div>
                    )}
                    <div className="muted small">{it.reason}</div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
      <form action={saveRoutineRules} className="stack">
        <input type="hidden" name="routineId" value={id} />
        <div className="card">
          <label className="check">
            <input type="checkbox" className="switch" name="enabled" defaultChecked={rr.enabled} /> <span>NextSet manages this routine</span>
          </label>
          <label className="check" style={{ marginTop: 10 }}>
            <input type="checkbox" className="switch" name="warmupsFollow" defaultChecked={rr.warmupsFollow !== false} />
            <span>
              Warm-up sets follow the working weight
              <br />
              <span className="muted small">Going from 60 to 62.5 kg turns a 40 kg warm-up into 42.5 kg</span>
            </span>
          </label>
        </div>
        {entries.map(([k, er]) => (
          <div className="card rule-card" key={k}>
            <div className="row">
              <b>
                {er.title}
                {resolveSide(er, auto) && <span className="side-tag">{SIDE_LABEL[resolveSide(er, auto)!]}</span>}
              </b>
              <span className="muted small">{er.state.fails ? `${er.state.fails} miss${er.state.fails === 1 ? "" : "es"} in a row` : er.state.stage ? `stage ${er.state.stage + 1}` : ""}</span>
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
              <div className="f f-increment">
                <label htmlFor={`${k}__increment`}>Increment ({u})</label>
                <input type="number" step="0.25" min="0" id={`${k}__increment`} name={`${k}__increment`} defaultValue={er.rule.increment} />
              </div>
              <div className="f f-roundStep">
                <label htmlFor={`${k}__roundStep`}>Round to ({u})</label>
                <input type="number" step="0.25" min="0.25" id={`${k}__roundStep`} name={`${k}__roundStep`} defaultValue={er.rule.roundStep} />
              </div>
              <div className="f f-repMin">
                <label htmlFor={`${k}__repMin`}>Rep range low</label>
                <input type="number" min="1" id={`${k}__repMin`} name={`${k}__repMin`} defaultValue={er.rule.repMin} placeholder="from routine" />
              </div>
              <div className="f f-repMax">
                <label htmlFor={`${k}__repMax`}>Rep range high</label>
                <input type="number" min="1" id={`${k}__repMax`} name={`${k}__repMax`} defaultValue={er.rule.repMax} placeholder="from routine" />
              </div>
              <div className="f f-targetReps">
                <label htmlFor={`${k}__targetReps`}>Target reps</label>
                <input type="number" min="1" id={`${k}__targetReps`} name={`${k}__targetReps`} defaultValue={er.rule.targetReps} placeholder="from routine" />
              </div>
              <div className="f f-targetRpe">
                <label htmlFor={`${k}__targetRpe`}>Target RPE</label>
                <input type="number" min="5" max="10" step="0.5" id={`${k}__targetRpe`} name={`${k}__targetRpe`} defaultValue={er.rule.targetRpe ?? 8} />
              </div>
              <div className="f f-backoffPct">
                <label htmlFor={`${k}__backoffPct`}>Back-off %</label>
                <input type="number" min="50" max="100" id={`${k}__backoffPct`} name={`${k}__backoffPct`} defaultValue={Math.round((er.rule.backoffPct ?? 0.9) * 100)} />
              </div>
              <div className="f f-tier">
                <label htmlFor={`${k}__tier`}>GZCLP tier</label>
                <select id={`${k}__tier`} name={`${k}__tier`} defaultValue={er.rule.tier ?? "T1"}>
                  <option value="T1">T1</option>
                  <option value="T2">T2</option>
                </select>
              </div>
            </div>
            {er.rule.kind !== "hold" && (
              <div className="fields-one" style={{ marginTop: 12 }}>
                <StackPhoto name={`${k}__stack`} units={user.units} label={`Weights this machine has (${u}, optional)`} defaultValue={(er.stack ?? []).map((kg) => Number(toUnit(kg, user.units).toFixed(2))).join(", ")} />
                {er.seenKg?.length ? (
                  <div className="muted small" style={{ marginTop: 4 }}>
                    Learned from your log: {er.seenKg.slice(-8).map((kg) => Number(toUnit(kg, user.units).toFixed(2))).join(", ")} {u}
                  </div>
                ) : null}
              </div>
            )}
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
        <div className="save-bar">
          <Submit className="btn primary big" busy="Saving">
            Save rules
          </Submit>
        </div>
      </form>
    </div>
  );
}
