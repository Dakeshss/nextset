import Link from "next/link";
import Freshen from "@/app/components/Freshen";
import LiftsView from "@/app/components/LiftsView";
import { HevyClient } from "@/lib/hevy";
import { logWorkouts } from "@/lib/liftlog";
import { myLifts } from "@/lib/lifts";
import { requireUserWith, viewerTz } from "@/lib/session";
import { getLifts, getRules, HISTORY_CAP, listChanges } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "My lifts, NextSet" };

export default async function Lifts({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [user, [rules, history, saved]] = await requireUserWith((id) => Promise.all([getRules(id), listChanges(id, HISTORY_CAP), getLifts(id)]));
  const tz = await viewerTz();
  let log = saved;
  let failed = false;
  if (!log && !user.disconnected) {
    // The first visit reads the last few weeks from Hevy, so there's something to train by straight away.
    try {
      await logWorkouts(user.userId, new HevyClient(user.userId));
      log = await getLifts(user.userId);
    } catch (e) {
      console.error("lifts: first read", user.userId, e);
      failed = true;
    }
  }
  const now = Date.now();
  const lifts = log ? myLifts(log, rules, history, user, now) : [];
  const usesRoutines = Object.values(rules.routines).some((r) => r.enabled);

  return (
    <div className="narrow">
      {sp.welcome && <div className="notice ok">You&apos;re set. Train however you like in Hevy: when you save a workout, your next targets are here.</div>}
      {sp.saved && <div className="notice ok">Saved. Your target is worked out with the new reps.</div>}
      {sp.error === "range" && <div className="notice err">Type two numbers between 1 and 30.</div>}
      {failed && <div className="notice err">Couldn&apos;t read your workouts from Hevy just now. Refresh the page in a minute.</div>}
      {user.disconnected && (
        <div className="notice err">
          NextSet lost access to your Hevy account. <a href="/api/oauth/start">Reconnect</a>
        </div>
      )}
      <div className="home-head">
        <div>
          <h1>My lifts</h1>
          <p className="muted" style={{ margin: "10px 0 0" }}>
            What to do next on every lift you log, from a routine or not.
          </p>
        </div>
        <div className="head-tools">{!user.disconnected && <Freshen />}</div>
      </div>
      {lifts.length > 0 ? (
        <LiftsView lifts={lifts} units={user.units} now={now} tz={tz} />
      ) : (
        !failed && <div className="card muted">Nothing here yet. Save a workout in Hevy, any workout, and each lift gets its next target.</div>
      )}
      {!usesRoutines && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Want the weights typed in for you?</h2>
          <p className="muted" style={{ margin: "0 0 14px" }}>
            Hevy only lets NextSet fill in a routine. Save a workout you like as a routine in Hevy, tick it here, and it opens with the next weights already in.
          </p>
          <Link className="btn small" href="/setup" prefetch={false}>
            Pick routines
          </Link>
        </div>
      )}
    </div>
  );
}
