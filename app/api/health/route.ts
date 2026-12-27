import { NextResponse } from "next/server";
import { getKV } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Public, read-only health check: says whether config is present and storage
 * answers, without revealing values or writing anything (so it can't be used
 * to fill storage).
 */
export async function GET() {
  const t = Date.now();
  let storage: { ok: boolean; ms: number };
  try {
    await Promise.race([getKV().get("health/probe"), new Promise((_, r) => setTimeout(() => r(new Error("timeout")), 5000))]);
    storage = { ok: true, ms: Date.now() - t };
  } catch {
    storage = { ok: false, ms: Date.now() - t };
  }
  const ok = !!process.env.HEVY_CLIENT_ID?.trim() && !!process.env.HEVY_CLIENT_SECRET?.trim() && storage.ok;
  return NextResponse.json({ ok, storage }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
