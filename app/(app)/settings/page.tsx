import Link from "next/link";
import { deleteEverything, saveSettings, signOut, signOutEverywhere, toggleRoutine, useDoubleProgression } from "@/app/actions";
import Submit from "@/app/components/Submit";
import { BAR } from "@/lib/loading";
import { REPLY_HELP } from "@/lib/replies";
import { requireUser } from "@/lib/session";
import { getRules } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings, NextSet" };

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
      {sp.switched != null && <div className="notice ok">Switched {Number(sp.switched) || 0} exercise(s) to double progression. Check the ranges on each routine&apos;s Rules page.</div>}
      {sp.error === "confirm" && <div className="notice err">Tick the box to confirm before deleting your data.</div>}

      <div className="stack">
        <form action={saveSettings} className="card" style={{ display: "grid", gap: 20 }}>
          <label className="check">
            <input type="checkbox" className="switch" name="askFirst" defaultChecked={user.askFirst} />
            <span>
              Ask me first
              <span className="muted small" style={{ display: "block" }}>
                Nothing changes in Hevy until you approve it here.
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
          <form action={useDoubleProgression} className="row" style={{ borderTop: "1px solid var(--line)", padding: "14px 0" }}>
            <div className="small">
              <b>Double progression for every weighted lift</b>
              <div className="muted">Same weight until every set reaches 12 reps, then add weight. Bodyweight holds stay as they are.</div>
            </div>
            <Submit className="btn small">Switch all</Submit>
          </form>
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
