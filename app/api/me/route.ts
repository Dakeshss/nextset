import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Whether this browser is signed in, so the landing page itself can be served ready-made. */
export async function GET() {
  const signedIn = !!(await currentUserId().catch(() => null));
  return NextResponse.json({ signedIn }, { headers: { "Cache-Control": "private, no-store" } });
}
