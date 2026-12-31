import Link from "next/link";
import { deleteEverything, saveRange, saveSettings, signOut, signOutEverywhere, toggleRoutine } from "@/app/actions";
import RangePicker from "@/app/components/RangePicker";
import Submit from "@/app/components/Submit";
import { BAR } from "@/lib/loading";
import { REPLY_HELP } from "@/lib/replies";
import { requireUser } from "@/lib/session";
import { getRules } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings, NextSet" };

function rangeNotice(range: string, lifts?: string) {
  const r = /^\d{1,2}(-\d{1,2})?$/.test(range) ? range : null;
  if (!r) return "Saved. New routines keep the reps they have in Hevy.";
  if (lifts == null) return `Saved. New routines get ${r} reps.`;
  const n = Number(lifts) || 0;
  return n ? `${n === 1 ? "One lift is" : `${n} lifts are`} on ${r} reps now, here and in Hevy. Undo it from Home if you change your mind.` : `Your lifts were already on ${r} reps.`;
}

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const routines = Object.values((await getRules(user.userId)).routines).sort((a, b) => a.title.localeCompare(b.title));
  const bars = user.units === "kg" ? [20, 15, 10] : [45, 35, 33];
  return (
    <div className="narrow">
      <h1>Settings</h1>
      <p className="muted">Signed in as {user.username}</p>
      {sp.saved && <div className="notice ok">Saved.</div>}
      {sp.error === "confirm" && <div className="notice err">Tick the box to confirm before deleting your data.</div>}

      <div className="stack">
        <form action={saveSettings} className="card" style={{ display: "grid", gap: 20 }}>
          <label className="check">
            <input type="checkbox" className="switch" name="askFirst" defaultChecked={user.askFirst} />
            <span>
              Ask me first
              <span className="muted small" style={{ display: "block" }}>
                New weights wait here until you approve them.
              </span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" className="switch" name="comeback" defaultChecked={user.comeback !== false} />
            <span>
              Ease me back in after time off
              <span className="muted small" style={{ display: "block" }}>
                After 2 weeks without a workout, weights drop a little (5%, more for longer breaks), then climb back in bigger steps.
              </span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" className="switch" name="plates" defaultChecked={user.plates !== false} />
            <span>
              Say which plates to load
              <span className="muted small" style={{ display: "block" }}>
                Adds “Load 20 + 1.25 a side” to the note when a barbell weight changes.
              </span>
            </span>
          </label>
          <div style={{ maxWidth: 220 }}>
            <label htmlFor="bar">Your barbell weighs</label>
            <select id="bar" name="bar" defaultValue={user.bar ?? BAR[user.units]}>
              {bars.map((b) => (
                <option key={b} value={b}>
                  {b} {user.units}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Submit className="btn primary" busy="Saving">
              Save settings
            </Submit>
          </div>
        </form>

        <form action={saveRange} className="card stack" id="reps">
          <div>
            <h2>Reps</h2>
            <p className="muted small" style={{ margin: 0 }}>
              The range for routines you add from now on.
            </p>
          </div>
          {sp.range && <div className="notice ok" style={{ margin: 0 }}>{rangeNotice(sp.range, sp.lifts)}</div>}
          {sp.missed && <div className="notice err" style={{ margin: 0 }}>Hevy didn&apos;t take it on {Number(sp.missed) === 1 ? "one routine" : `${Number(sp.missed) || 0} routines`}, so {Number(sp.missed) === 1 ? "that one keeps" : "those keep"} the old reps. Try again in a minute.</div>}
          {sp.error === "range" && <div className="notice err" style={{ margin: 0 }}>Type two numbers between 1 and 30.</div>}
          <RangePicker value={user.repRange} />
          <label className="check">
            <input type="checkbox" className="switch" name="existing" />
            <span>
              Change the lifts I already have too
              <span className="muted small" style={{ display: "block" }}>
                Every weighted lift in the routines that are on, here and in Hevy. Weights stay the same. GZCLP, RPE and top-set lifts keep their own reps.
              </span>
            </span>
          </label>
          <div>
            <Submit className="btn primary" busy="Updating Hevy">
              Save reps
            </Submit>
          </div>
        </form>

        <section style={{ paddingTop: 22 }}>
          <h2>Things you can type in Hevy</h2>
          <p className="muted">Put one of these in an exercise&apos;s note while you train. NextSet reads it when you save the workout.</p>
          <table className="rules">
            <tbody>
              {REPLY_HELP.map((r) => (
                <tr key={r.reply}>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <b>{r.say}</b>
                  </td>
                  <td className="muted">{r.does}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section style={{ paddingTop: 22 }}>
          <div className="row" style={{ marginBottom: 6 }}>
            <h2 style={{ margin: 0 }}>Routines</h2>
            <Link className="btn small" href="/setup" prefetch={false}>
              Add or change units
            </Link>
          </div>
          {routines.map((r) => (
            <div className="row" key={r.routineId} style={{ borderTop: "1px solid var(--line)", padding: "14px 0" }}>
              <div>
                <b>{r.title}</b>
                <div className="muted small">
                  {Object.keys(r.exercises).length} exercises, {r.enabled ? "on" : "off"}
                </div>
              </div>
              <div className="actions" style={{ marginTop: 0 }}>
                <Link className="btn small" href={`/routines/${r.routineId}`} prefetch={false}>
                  Rules
                </Link>
                <form action={toggleRoutine}>
                  <input type="hidden" name="routineId" value={r.routineId} />
                  <Submit className="btn small ghost" busy="Updating Hevy">
                    {r.enabled ? "Turn off" : "Turn on"}
                  </Submit>
                </form>
              </div>
            </div>
          ))}
        </section>

        <section style={{ paddingTop: 22 }}>
          <h2>Your data</h2>
          <div className="actions" style={{ marginTop: 0 }}>
            <a className="btn small" href="/api/export" download>
              Download my data
            </a>
            <form action={signOut}>
              <Submit className="btn small ghost">Sign out</Submit>
            </form>
            <form action={signOutEverywhere}>
              <Submit className="btn small ghost">Sign out on all devices</Submit>
            </form>
          </div>
          <form action={deleteEverything} className="row" style={{ marginTop: 20 }}>
            <label className="check small">
              <input type="checkbox" name="confirm" required /> <span>I&apos;m sure: delete everything NextSet stores about me</span>
            </label>
            <Submit className="btn small danger" busy="Deleting">
              Delete all my data
            </Submit>
          </form>
        </section>
      </div>
    </div>
  );
}
