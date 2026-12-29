import { NextResponse, type NextRequest } from "next/server";
import { config } from "@/lib/config";
import { safeEqual } from "@/lib/crypto";
import { exchangeCode, sealTokens } from "@/lib/hevy";
import { sessionCookie } from "@/lib/session";
import { getUser, saveUser } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const back = (code: "cancelled" | "hevy" | "expired" | "failed") => NextResponse.redirect(`${config.appUrl}/?error=${code}`);
  if (p.get("error")) return back(p.get("error") === "access_denied" ? "cancelled" : "hevy");
  const code = p.get("code");
  const state = p.get("state");
  const expected = req.cookies.get("ns_oauth_state")?.value;
  if (!code || !state || !expected || !safeEqual(state, expected)) return back("expired");

  try {
    const t0 = Date.now();
    const t = await exchangeCode(code);
    console.log("oauth: token exchange ok", Date.now() - t0, "ms");
    const existing = await getUser(t.user_id);
    console.log("oauth: user read ok", Date.now() - t0, "ms");
    await saveUser({
      // Signing in again keeps every setting: only what Hevy just told us is new.
      ...existing,
      userId: t.user_id,
      username: t.username ?? existing?.username ?? "lifter",
      profilePic: t.profile_pic ?? existing?.profilePic ?? null,
      tokens: sealTokens(t),
      units: existing?.units ?? "kg",
      askFirst: existing?.askFirst ?? false,
      connectedAt: existing?.connectedAt ?? new Date().toISOString(),
      setupDone: existing?.setupDone ?? false,
      // A new account starts at a fresh version, so a cookie from before a "delete my data" never works again.
      sessionVersion: existing?.sessionVersion ?? Math.floor(Date.now() / 1000),
      disconnected: false,
    });
    console.log("oauth: user saved", Date.now() - t0, "ms");
    const res = NextResponse.redirect(`${config.appUrl}${existing?.setupDone ? "/dashboard" : "/setup"}`);
    res.cookies.set(sessionCookie(t.user_id, (await getUser(t.user_id))?.sessionVersion ?? 0));
    res.cookies.delete("ns_oauth_state");
    return res;
  } catch (e) {
    console.error("oauth callback", e);
    return back("failed");
  }
}
