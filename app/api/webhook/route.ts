import { after, NextResponse } from "next/server";
import { config } from "@/lib/config";
import { verifyHevySignature } from "@/lib/crypto";
import { processWorkout } from "@/lib/process";

export const dynamic = "force-dynamic";

/**
 * Hevy POSTs here when a connected user saves a workout. We must answer 200
 * within 5 seconds, so the work runs after the response. Duplicates are
 * expected (Hevy retries) and are ignored by processWorkout.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyHevySignature(raw, req.headers.get("hevy-signature"), config.clientSecret)) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }
  let event: { type?: string; workoutId?: string; userId?: string };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true, ignored: "not json" });
  }
  if (event.type === "workout.created" && event.workoutId && event.userId) {
    const { userId, workoutId } = event;
    after(async () => {
      try {
        const r = await processWorkout(userId, workoutId);
        console.log("processed", workoutId, r.status, r.reason ?? "");
      } catch (e) {
        // The hourly sync picks it up later.
        console.error("process failed", workoutId, e);
      }
    });
  }
  return NextResponse.json({ ok: true });
}
