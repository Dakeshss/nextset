import { saveSetup } from "@/app/actions";
import RangePicker from "@/app/components/RangePicker";
import Submit from "@/app/components/Submit";
import { HevyClient } from "@/lib/hevy";
import { plainTitle } from "@/lib/routine";
import { requireUser } from "@/lib/session";
import { getRules } from "@/lib/store";
import type { Routine } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up, NextSet" };

export default async function Setup({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const saveFailed = (await searchParams).error === "hevy";
  const user = await requireUser();
  let routines: Routine[] = [];
  let error: string | null = null;
  try {
    routines = await new HevyClient(user.userId).listRoutines();
  } catch (e) {
    console.error("setup page: list routines", e);
    error = "hevy";
  }
  const rules = await getRules(user.userId);

  return (
    <div className="narrow stack">
      <div>
        <h1>{user.setupDone ? "Your routines" : `Hi ${user.username}, pick your routines`}</h1>
        <p className="muted">NextSet only touches the ones you tick. It picks a rule for each exercise, and you can change any of them later.</p>
      </div>
      {saveFailed && <div className="notice err">Couldn&apos;t reach Hevy to save your setup. Nothing was changed; please try again in a minute.</div>}
      {error && <div className="notice err">Couldn&apos;t load your routines from Hevy just now. Refresh the page in a minute.</div>}
      <form action={saveSetup} className="stack">
        <div className="card stack">
          <h2>Units</h2>
          <div className="row" style={{ justifyContent: "flex-start", gap: 24 }}>
            <label className="check">
              <input type="radio" name="units" value="kg" defaultChecked={user.units === "kg"} /> Kilograms
            </label>
            <label className="check">
              <input type="radio" name="units" value="lb" defaultChecked={user.units === "lb"} /> Pounds
            </label>
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            Use the same unit as your Hevy app, so weights round to plates you actually have.
          </p>
        </div>
        <div className="card stack">
          <h2>Routines</h2>
          {routines.length === 0 && !error && <p className="muted">You don&apos;t have any routines in Hevy, and that&apos;s fine.</p>}
          {routines.map((r) => (
            <label className="check" key={r.id}>
              <input type="checkbox" name="routine" value={r.id} defaultChecked={rules.routines[r.id]?.enabled ?? !user.setupDone} />
              <span>
                {plainTitle(r.title)} <span className="muted small" style={{ display: "block" }}>{r.exercises.length} exercises</span>
              </span>
            </label>
          ))}
          <p className="muted small" style={{ marginBottom: 0 }}>
            Build your workouts as you go? {routines.length > 0 && "Leave them all unticked. "}My lifts shows your next target for every exercise you log.
          </p>
        </div>
        <div className="card stack">
          <div>
            <h2>Reps</h2>
            <p className="muted small" style={{ margin: 0 }}>
              {user.setupDone
                ? "For routines you add now. To change the ones you already have, use Settings."
                : "Pick a range and NextSet puts it on every weighted lift in the routines you ticked, here and in Hevy. Weights stay the same. You can undo it, or change any lift later."}
            </p>
          </div>
          <RangePicker value={user.repRange} />
        </div>
        <div className="card">
          <label className="check">
            <input type="checkbox" className="switch" name="askFirst" defaultChecked={user.askFirst} />
            <span>
              Ask me first
              <span className="muted small" style={{ display: "block" }}>
                New weights wait here until you approve them.
              </span>
            </span>
          </label>
        </div>
        <Submit className="btn primary big" busy="Setting up">
          {user.setupDone ? "Save" : "Start progressing"}
        </Submit>
      </form>
    </div>
  );
}
