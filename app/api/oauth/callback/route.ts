import { NextResponse, type NextRequest } from "next/server";
import { config } from "@/lib/config";
import { safeEqual } from "@/lib/crypto";
import { exchangeCode, sealTokens } from "@/lib/hevy";
import { sessionCookie } from "@/lib/session";
import { getUser, saveUser } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const back = (msg: string) => NextResponse.redirect(`${config.appUrl}/?error=${encodeURIComponent(msg)}`);
  if (p.get("error")) return back(p.get("error") === "access_denied" ? "You cancelled the connection." : "Hevy returned an error.");
  const code = p.get("code");
  const state = p.get("state");
  const expected = req.cookies.get("ns_oauth_state")?.value;
  if (!code || !state || !expected || !safeEqual(state, expected)) return back("Sign-in expired. Please try again.");

  try {
    const t0 = Date.now();
    const t = await exchangeCode(code);
    console.log("oauth: token exchange ok", Date.now() - t0, "ms");
    const existing = await getUser(t.user_id);
    console.log("oauth: user read ok", Date.now() - t0, "ms");
    await saveUser({
      userId: t.user_id,
      username: t.username ?? existing?.username ?? "lifter",
      profilePic: t.profile_pic ?? existing?.profilePic ?? null,
      tokens: sealTokens(t),
      units: existing?.units ?? "kg",
      askFirst: existing?.askFirst ?? false,
      connectedAt: existing?.connectedAt ?? new Date().toISOString(),
      lastSyncAt: existing?.lastSyncAt,
      setupDone: existing?.setupDone ?? false,
      disconnected: false,
    });
    console.log("oauth: user saved", Date.now() - t0, "ms");
    const res = NextResponse.redirect(`${config.appUrl}${existing?.setupDone ? "/dashboard" : "/setup"}`);
    res.cookies.set(sessionCookie(t.user_id));
    res.cookies.delete("ns_oauth_state");
    return res;
  } catch (e) {
    console.error("oauth callback", e);
    return back("Could not finish connecting to Hevy. Please try again.");
  }
}
