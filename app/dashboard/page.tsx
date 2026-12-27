import Link from "next/link";
import LocalTime from "@/app/components/LocalTime";
import { approve, deleteEverything, refreshNow, reject, saveSettings, signOut, signOutEverywhere, syncNow, toggleRoutine, undo, redo, useDoubleProgression } from "@/app/actions";
import { after } from "next/server";
import { refreshRoutines, syncUser } from "@/lib/process";
import { setsUpdated } from "@/lib/edits";
import { summarizeSets } from "@/lib/format";
import { canUndo } from "@/lib/process";
import { RULE_LABELS } from "@/lib/rules/guess";
import { requireUser } from "@/lib/session";
import { getRules, HISTORY_CAP, listChanges, type ChangeRecord } from "@/lib/store";
import type { Units } from "@/lib/types";

export const dynamic = "force-dynamic";

const STATUS: Record<ChangeRecord["status"], string> = {
  applied: "Updated in Hevy",
  applying: "Updating Hevy…",
  pending: "Waiting for you",
  undone: "Undone",
  rejected: "Skipped",
  nochange: "No change",
  error: "Error",
};

// Fixed messages only: never print text taken from the URL.
const DASH_ERRORS: Record<string, string> = {
  "undo-latest": "Only the latest change to a routine can be undone.",
  "not-pending": "That change isn't waiting for approval any more.",
  sync: "Sync failed. Hevy may be busy; NextSet tries again on its own every hour.",
  refresh: "Couldn't read your routines from Hevy just now. Try again in a minute.",
  confirm: "Tick the box to confirm before deleting your data.",
  action: "Something went wrong talking to Hevy. Nothing was changed; please try again.",
};

function ChangeCard({ c, units, undoable, redoable }: { c: ChangeRecord; units: Units; undoable: boolean; redoable: boolean }) {
  const shown = [...c.items].sort((a, b) => Number(b.changed) - Number(a.changed));
  return (
    <div className="card">
      <div className="change-head">
        <div>
          <h3 style={{ margin: 0 }}>{c.workoutTitle}</h3>
          <div className="muted small">
            <LocalTime iso={c.createdAt} /> · {c.routineTitle}
          </div>
        </div>
        <span className={`pill ${c.status}`}>{STATUS[c.status]}</span>
      </div>
      {shown.map((i) => (
        <div className="item" key={`${i.index}:${i.templateId}`}>
          <div className="t">
            {i.title} <span className="muted small">· {RULE_LABELS[i.ruleKind]}</span>
          </div>
          {i.changed && (
            <div className="diff">
              <span className="from">{summarizeSets(i.before, units)}</span>
              <br />
              <span className="to">→ {summarizeSets(i.after, units)}</span>
            </div>
          )}
          <div className="muted small">{i.reason}</div>
          {i.stall && <div className="stall">⚠ {i.stall}</div>}
        </div>
      ))}
      {c.status === "pending" && (
        <div className="actions">
          <form action={approve}>
            <input type="hidden" name="changeId" value={c.id} />
            <button className="btn primary small">Approve and update Hevy</button>
          </form>
          <form action={reject}>
            <input type="hidden" name="changeId" value={c.id} />
            <button className="btn small ghost">Skip</button>
          </form>
        </div>
      )}
      {redoable && (
        <div className="actions">
          <form action={redo}>
            <input type="hidden" name="changeId" value={c.id} />
            <button className="btn small">Redo with current rules</button>
          </form>
        </div>
      )}
      {undoable && (
        <div className="actions">
          <form action={undo}>
            <input type="hidden" name="changeId" value={c.id} />
            <button className="btn small">Undo</button>
          </form>
        </div>
      )}
    </div>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  // Pick up edits made to routines in Hevy on every visit (30 s guard against double loads).
  const refreshed = sp.refreshed ? null : await refreshRoutines(user.userId, undefined, 30_000, user).catch((e) => (console.error("refreshRoutines", e), null));
  // If Hevy's webhook didn't reach us, opening NextSet still picks up the workout: check for missed
  // ones (at most every 2 minutes), wait up to 4 s so the result shows now, and let the rest finish after.
  if (user.setupDone && !user.disconnected && (!user.lastSyncAt || Date.now() - Date.parse(user.lastSyncAt) > Number(process.env.NEXTSET_SYNC_EVERY_MS ?? 120_000))) {
    const job = syncUser(user.userId).catch((e) => (console.error("dashboard sync", e), null));
    after(() => job);
    await Promise.race([job, new Promise((r) => setTimeout(r, 4_000))]);
  }
  const fresh = { ...user, otherRoutines: refreshed?.otherRoutines ?? user.otherRoutines };
  const [rules, history] = await Promise.all([getRules(user.userId), listChanges(user.userId, HISTORY_CAP)]);
  const changes = history.slice(0, 40);
  const routines = Object.values(rules.routines).sort((a, b) => a.title.localeCompare(b.title));
  const recentSets = setsUpdated(history, Date.now() - 30 * 864e5);
  const pending = changes.filter((c) => c.status === "pending");
  const rest = changes.filter((c) => c.status !== "pending");
  const undoable = new Set<string>();
  for (const c of changes) if (await canUndo(user.userId, c, changes)) undoable.add(c.id);
  // An undone change can be redone only if nothing newer happened to that routine.
  const redoable = new Set(changes.filter((c) => c.kind !== "comeback" && (c.status === "undone" || c.status === "nochange") && changes.find((x) => x.routineId === c.routineId)?.id === c.id).map((c) => c.id));

  return (
    <div className="stack">
      {sp.welcome && (
        <div className="notice ok">
          You&apos;re set. Next time you save a workout from one of your routines in Hevy, the next session will appear here and in the routine itself.
        </div>
      )}
      {sp.error && <div className="notice err">{DASH_ERRORS[String(sp.error)] ?? DASH_ERRORS.action}</div>}
      {sp.switched != null && <div className="notice ok">Switched {sp.switched} exercise(s) to double progression. Check the ranges on each routine&apos;s Rules page.</div>}
      {sp.refreshed && <div className="notice ok">Routines re-read from Hevy.</div>}
      {sp.synced != null && <div className="notice">Sync finished: {sp.synced === "0" ? "nothing new" : `${sp.synced} workout(s) processed`}.</div>}
      {user.disconnected && (
        <div className="notice err">
          NextSet lost access to your Hevy account. <a href="/api/oauth/start">Reconnect</a>
        </div>
      )}

      <div className="row">
        <div>
          <h1 style={{ fontSize: "2rem", marginBottom: 4 }}>Your progress</h1>
          <div className="muted">Signed in as {user.username}</div>
        </div>
        <div className="actions" style={{ marginTop: 0 }}>
          <Link className="btn small" href="/progress">
            Progress
          </Link>
          <form action={syncNow}>
            <button className="btn small">Sync now</button>
          </form>
        </div>
      </div>

      <div className="grid3">
        <div className="card">
          <div className="stat">{recentSets}</div>
          <div className="muted small">{recentSets === 1 ? "set" : "sets"} updated for you in the last 30 days</div>
        </div>
        <div className="card">
          <div className="stat">{routines.filter((r) => r.enabled).length}</div>
          <div className="muted small">routines managed</div>
        </div>
        <div className="card">
          <div className="stat">{pending.length}</div>
          <div className="muted small">waiting for approval</div>
        </div>
      </div>

      {pending.length > 0 && (
        <section className="stack" style={{ marginTop: 28 }}>
          <h2>Waiting for you</h2>
          {pending.map((c) => (
            <ChangeCard key={c.id} c={c} units={user.units} undoable={false} redoable={false} />
          ))}
        </section>
      )}

      <section className="stack" style={{ marginTop: 28 }}>
        <h2>Changes</h2>
        {rest.length === 0 && (
          <div className="card muted">
            Nothing yet. Start a workout from a managed routine in Hevy and save it. Changes show up here within seconds.
          </div>
        )}
        {rest.map((c) => (
          <ChangeCard key={c.id} c={c} units={user.units} undoable={undoable.has(c.id)} redoable={redoable.has(c.id)} />
        ))}
      </section>

      <section className="stack" style={{ marginTop: 28 }}>
        <div className="row">
          <h2 style={{ margin: 0 }}>Routines</h2>
          <div className="actions" style={{ marginTop: 0 }}>
            <form action={refreshNow}>
              <button className="btn small ghost">Refresh from Hevy</button>
            </form>
            <Link className="btn small" href="/setup">
              Add routines
            </Link>
          </div>
        </div>
        {(fresh.otherRoutines ?? []).filter((o) => !rules.routines[o.id]).length > 0 && (
          <div className="notice">
            New in Hevy: <b>{(fresh.otherRoutines ?? []).filter((o) => !rules.routines[o.id]).map((o) => o.title).join(", ")}</b>. NextSet only manages routines you pick. <Link href="/setup">Add it</Link>
          </div>
        )}
        {routines.length === 0 && <div className="card muted">No routines yet. <Link href="/setup">Pick some</Link>.</div>}
        {routines.map((r) => (
          <div className="card row" key={r.routineId}>
            <div>
              <b>{r.title}</b>
              <div className="muted small">
                {Object.keys(r.exercises).length} exercises · {r.enabled ? "On" : "Off"}
              </div>
              <div className="muted small">
                {Object.values(r.exercises)
                  .sort((a, b) => a.index - b.index)
                  .map((e) => e.title)
                  .join(" · ")}
              </div>
            </div>
            <div className="actions" style={{ marginTop: 0 }}>
              <Link className="btn small" href={`/routines/${r.routineId}`}>
                Rules
              </Link>
              <form action={toggleRoutine}>
                <input type="hidden" name="routineId" value={r.routineId} />
                <button className="btn small ghost">{r.enabled ? "Turn off" : "Turn on"}</button>
              </form>
            </div>
          </div>
        ))}
      </section>

      <section className="stack" style={{ marginTop: 28 }}>
        <h2>Settings</h2>
        <form action={saveSettings} className="card row">
          <div style={{ display: "grid", gap: 12 }}>
            <label className="check">
              <input type="checkbox" name="askFirst" defaultChecked={user.askFirst} />
              <span>Ask me first before changing any routine</span>
            </label>
            <label className="check">
              <input type="checkbox" name="comeback" defaultChecked={user.comeback !== false} />
              <span>
                Ease me back in after time off
                <span className="muted small" style={{ display: "block" }}>
                  After 2 weeks without a workout, weights drop a little (5%, more for longer breaks), then climb back in bigger steps.
                </span>
              </span>
            </label>
          </div>
          <button className="btn small">Save</button>
        </form>
        <form action={useDoubleProgression} className="card row">
          <div className="small">
            <b>Double progression for all weighted lifts</b>
            <div className="muted">Same weight until every set reaches 12 reps, then add weight. Every weighted lift gets the standard 8-12 range (change any on its Rules page). Bodyweight holds stay as they are.</div>
          </div>
          <button className="btn small">Switch all</button>
        </form>
        <div className="card row">
          <div className="muted small">Units: {user.units}. To switch, go through setup again.</div>
          <Link className="btn small" href="/setup">
            Setup
          </Link>
        </div>
        <div className="actions">
          <form action={signOut}>
            <button className="btn small ghost">Sign out</button>
          </form>
          <form action={signOutEverywhere}>
            <button className="btn small ghost">Sign out on all devices</button>
          </form>
        </div>
        <form action={deleteEverything} className="card row">
          <label className="check small">
            <input type="checkbox" name="confirm" required /> I&apos;m sure: delete everything NextSet stores about me
          </label>
          <button className="btn small danger">Delete all my data</button>
        </form>
        <div>
        </div>
      </section>
    </div>
  );
}
