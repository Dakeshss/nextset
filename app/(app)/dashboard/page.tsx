import Link from "next/link";
import { redirect } from "next/navigation";
import { answerStuckLift, approve, redo, refreshNow, reject, syncNow, undo } from "@/app/actions";
import Freshen from "@/app/components/Freshen";
import HomeView from "@/app/components/HomeView";
import Submit from "@/app/components/Submit";
import { setsUpdated } from "@/lib/edits";
import { homeModel } from "@/lib/home";
import { canUndo } from "@/lib/process";
import { requireUserWith, viewerTz } from "@/lib/session";
import { getRules, HISTORY_CAP, listChanges, type ChangeRecord } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Home, NextSet" };

// Fixed messages only: never print text taken from the URL.
const DASH_ERRORS: Record<string, string> = {
  "undo-latest": "Only the latest change to a routine can be undone.",
  "not-pending": "That change isn't waiting for approval any more.",
  sync: "Sync failed. Hevy may be busy; NextSet tries again on its own every hour.",
  refresh: "Couldn't read your routines from Hevy just now. Try again in a minute.",
  light: "That lift is already too light to drop back any further.",
  action: "Something went wrong talking to Hevy. Nothing was changed; please try again.",
};

const withId = (c: ChangeRecord) => <input type="hidden" name="changeId" value={c.id} />;

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // Show what we already have, now. Freshen checks Hevy behind the page and redraws it if anything is new.
  const [user, [rules, history]] = await requireUserWith((id) => Promise.all([getRules(id), listChanges(id, HISTORY_CAP)]));
  // Someone who trains without routines has nothing on this page: their targets are in My lifts.
  if (user.setupDone && !Object.keys(rules.routines).length && !history.length && !Object.keys(sp).length) redirect("/lifts");
  const tz = await viewerTz();
  const changes = history.slice(0, 40);
  const undoable = new Set<string>();
  for (const c of changes) if (await canUndo(user.userId, c, changes)) undoable.add(c.id);
  // An undone change can be redone only if nothing newer happened to that routine.
  const redoable = new Set(changes.filter((c) => !c.kind && (c.status === "undone" || c.status === "nochange") && changes.find((x) => x.routineId === c.routineId)?.id === c.id).map((c) => c.id));
  const unmanaged = (user.otherRoutines ?? []).filter((o) => !rules.routines[o.id]);
  const now = Date.now();

  return (
    <>
      {sp.welcome && <div className="notice ok">You&apos;re set. Save a workout from one of your routines in Hevy and the next one appears here, and in the routine itself.{Number(sp.lifts) > 0 && ` Your rep range is on ${Number(sp.lifts) === 1 ? "one lift" : `${Number(sp.lifts)} lifts`} now, in Hevy too.`}</div>}
      {sp.missed && <div className="notice err">Hevy didn&apos;t take the rep range on {Number(sp.missed) === 1 ? "one routine" : `${Number(sp.missed) || 0} routines`}. Set it again from Settings in a minute.</div>}
      {sp.error && <div className="notice err">{Object.hasOwn(DASH_ERRORS, String(sp.error)) ? DASH_ERRORS[String(sp.error)] : DASH_ERRORS.action}</div>}
      {sp.refreshed && <div className="notice ok">Routines re-read from Hevy.</div>}
      {sp.synced != null && <div className="notice">{sp.synced === "0" ? "Checked Hevy. Nothing new." : `Checked Hevy. ${sp.synced === "1" ? "One workout" : `${Number(sp.synced) || 0} workouts`} picked up.`}</div>}
      {user.disconnected && (
        <div className="notice err">
          NextSet lost access to your Hevy account. <a href="/api/oauth/start">Reconnect</a>
        </div>
      )}
      <HomeView
        {...homeModel(rules, history, user.units)}
        changes={changes}
        undoable={undoable}
        redoable={redoable}
        units={user.units}
        setsUpdated={setsUpdated(history, now - 30 * 864e5)}
        now={now}
        tz={tz}
        slots={{
          rulesHref: (id) => `/routines/${id}`,
          approve: (c) => (
            <>
              <form action={approve}>
                {withId(c)}
                <Submit className="btn primary" busy="Updating Hevy">
                  Approve and update Hevy
                </Submit>
              </form>
              <form action={reject}>
                {withId(c)}
                <Submit className="btn ghost">Skip</Submit>
              </form>
            </>
          ),
          undo: (c) => (
            <form action={undo}>
              {withId(c)}
              <Submit className="btn small" busy="Putting it back">
                Undo
              </Submit>
            </form>
          ),
          redo: (c) => (
            <form action={redo}>
              {withId(c)}
              <Submit className="btn small" busy="Working it out">
                Redo with current rules
              </Submit>
            </form>
          ),
          stuck: (s, choice, label) => (
            <form action={answerStuckLift}>
              <input type="hidden" name="routineId" value={s.routineId} />
              <input type="hidden" name="key" value={s.key} />
              <input type="hidden" name="choice" value={choice} />
              <Submit className="btn small" busy="Updating Hevy">
                {label}
              </Submit>
            </form>
          ),
        }}
        tools={
          <div className="head-tools">
            {user.setupDone && !user.disconnected && <Freshen />}
            <form action={syncNow}>
              <Submit className="btn" busy="Checking Hevy">
                Sync now
              </Submit>
            </form>
          </div>
        }
        below={
          <div className="actions" style={{ alignItems: "center" }}>
            {unmanaged.length > 0 && (
              <div className="notice" style={{ margin: 0, flex: "1 1 100%" }}>
                New in Hevy: <b>{unmanaged.map((o) => o.title).join(", ")}</b>. NextSet only touches routines you pick. <Link href="/setup">Add it</Link>
              </div>
            )}
            <Link className="btn small" href="/setup" prefetch={false}>
              Add routines
            </Link>
            <form action={refreshNow}>
              <Submit className="btn small ghost" busy="Reading Hevy">
                Refresh from Hevy
              </Submit>
            </form>
          </div>
        }
      />
    </>
  );
}
