import { NextResponse } from "next/server";
import { getKV } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Checks storage and config without revealing any values. */
export async function GET() {
  const out: Record<string, unknown> = {
    clientId: !!process.env.HEVY_CLIENT_ID?.trim(),
    clientSecret: !!process.env.HEVY_CLIENT_SECRET?.trim(),
    appUrl: process.env.APP_URL || process.env.URL || null,
  };
  const t0 = Date.now();
  try {
    const kv = getKV();
    const key = `health/${t0}`;
    await Promise.race([kv.set(key, { t0 }), new Promise((_, r) => setTimeout(() => r(new Error("set timeout 8s")), 8000))]);
    const got = await kv.get<{ t0: number }>(key);
    await kv.delete(key);
    out.storage = got?.value.t0 === t0 ? "ok" : "mismatch";
  } catch (e) {
    out.storage = `error: ${(e as Error).message}`;
  }
  out.storageMs = Date.now() - t0;
  return NextResponse.json(out);
}
