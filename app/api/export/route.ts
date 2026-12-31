import { NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { getLifts, getRules, HISTORY_CAP, listChanges } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Everything NextSet stores about the signed-in lifter, apart from the keys to their Hevy account. */
export async function GET() {
  const user = await requireUser();
  const { tokens: _secret, sessionVersion: _v, ...profile } = user;
  const [rules, history, lifts] = await Promise.all([getRules(user.userId), listChanges(user.userId, HISTORY_CAP), getLifts(user.userId)]);
  return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), profile, rules, history, lifts }, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="nextset-data.json"', "Cache-Control": "private, no-store" },
  });
}
