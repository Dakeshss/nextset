import { NextResponse } from "next/server";
import { getKV } from "@/lib/store";

export const dynamic = "force-dynamic";

const within = <T,>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<never>((_, r) => setTimeout(() => r(new Error(`${label} timed out after ${ms} ms`)), ms))]);

async function probe(label: string, fn: () => Promise<unknown>) {
  const t = Date.now();
  try {
    const v = await within(fn(), 6000, label);
    return { label, ok: true, ms: Date.now() - t, result: v === null ? "null" : typeof v === "string" ? v : typeof v };
  } catch (e) {
    return { label, ok: false, ms: Date.now() - t, error: (e as Error).message };
  }
}

/** Checks storage and config without revealing any values. */
export async function GET(req: Request) {
  const out: Record<string, unknown> = {
    clientId: !!process.env.HEVY_CLIENT_ID?.trim(),
    clientSecret: !!process.env.HEVY_CLIENT_SECRET?.trim(),
    appUrl: process.env.APP_URL || process.env.URL || null,
  };
  const kv = getKV();
  const key = `health/${Date.now()}`;
  out.checks = [await probe("set", () => kv.set(key, { ok: 1 })), await probe("get existing", () => kv.get(key)), await probe("delete", () => kv.delete(key))];
  if (new URL(req.url).searchParams.has("deep")) {
    const { getStore } = await import("@netlify/blobs");
    const strong = getStore({ name: "nextset", consistency: "strong" });
    const eventual = getStore({ name: "nextset" });
    (out.checks as unknown[]).push(
      await probe("get missing (KV)", () => kv.get(`health/missing-${Date.now()}`)),
      await probe("strong getWithMetadata missing", () => strong.getWithMetadata(`health/missing-${Date.now()}`, { type: "json" })),
      await probe("strong get missing", () => strong.get(`health/missing-${Date.now()}`, { type: "json" })),
      await probe("eventual get missing", () => eventual.get(`health/missing-${Date.now()}`, { type: "json" })),
      await probe("strong getMetadata missing", () => strong.getMetadata(`health/missing-${Date.now()}`)),
      await probe("KV delete missing", () => kv.delete(`health/missing-${Date.now()}`)),
      await probe("KV onlyIfNew on existing", async () => {
        const k = `health/dup-${Date.now()}`;
        await kv.set(k, { a: 1 });
        const second = await kv.set(k, { a: 2 }, { onlyIfNew: true });
        await kv.delete(k);
        return second ? "wrote twice (bad)" : "refused second write (good)";
      }),
      await probe("KV onlyIfMatch stale", async () => {
        const k = `health/etag-${Date.now()}`;
        await kv.set(k, { a: 1 });
        const ok = await kv.set(k, { a: 2 }, { onlyIfMatch: '"stale-etag"' });
        await kv.delete(k);
        return ok ? "accepted stale etag (bad)" : "refused stale etag (good)";
      }),
    );
  }
  return NextResponse.json(out);
}
