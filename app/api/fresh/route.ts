import { NextResponse } from "next/server";
import { refreshRoutines, syncUser } from "@/lib/process";
import { signedInUser } from "@/lib/session";
import { getUser } from "@/lib/store";
import { syncDue } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Catch up with Hevy: missed workouts first, then edits to routines. Home shows what we
 * already have straight away and calls this behind it, so nobody waits on Hevy to see a page.
 */
export async function POST() {
  const user = await signedInUser();
  if (!user) return NextResponse.json({ error: "signed out" }, { status: 401 });
  if (user.disconnected || !user.setupDone) return NextResponse.json({ changed: false });
  let changed = false;
  let failed = false;
  if (syncDue(user)) {
    try {
      changed = (await syncUser(user.userId)).changed;
    } catch (e) {
      failed = true;
      console.error("fresh: sync", user.userId, e);
    }
  }
  try {
    changed = !!(await refreshRoutines(user.userId, undefined, 30_000)).changed || changed;
  } catch (e) {
    failed = true;
    console.error("fresh: routines", user.userId, e);
  }
  // Hevy may have just told us our access is gone: the page should say so.
  if (failed && (await getUser(user.userId))?.disconnected) changed = true;
  return NextResponse.json({ changed, failed }, { headers: { "Cache-Control": "private, no-store" } });
}
