// Measures storage round trips and wall time for the dashboard and Progress
// data paths, with Netlify Blobs-like latency. Run: npx tsx bench/latency.ts
import { MemoryKV, setKV, saveChange, listChanges, type KV, type ChangeRecord } from "../lib/store";

const LAT = Number(process.env.LAT_MS ?? 40); // per storage request, typical Function -> Blobs
const CONC = Number(process.env.CONC ?? 10);
class SlowKV implements KV {
  ops = 0;
  constructor(private inner: KV, private blobsLike = true) {}
  private active = 0;
  private queue: Array<() => void> = [];
  private async wait(n = 1) {
    if (!n) return;
    this.ops += n;
    // At most CONC requests in flight, like a real connection pool / rate limit.
    if (this.active >= CONC) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    await new Promise((r) => setTimeout(r, LAT));
    this.active--;
    this.queue.shift()?.();
  }
  // Production BlobsKV sends HEAD and GET together: two requests, one round trip.
  async get<T>(k: string) { await Promise.all([this.wait(), this.blobsLike ? this.wait() : null]); return this.inner.get<T>(k); }
  async set(k: string, v: unknown, o?: any) { await this.wait(); return this.inner.set(k, v, o); }
  async delete(k: string) { await this.wait(); return this.inner.delete(k); }
  async list(p: string) { await this.wait(); return this.inner.list(p); }
}

function change(i: number): ChangeRecord {
  const sets = [1, 2, 3].map(() => ({ type: "normal", weight_kg: 60 + i, reps: null, rep_range: { start: 8, end: 12 } }));
  return {
    id: `2026-${String(i).padStart(5, "0")}`, userId: "U", workoutId: `W${i}`, workoutTitle: "Upper", routineId: "R", routineTitle: "Upper",
    createdAt: new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString(), status: "applied",
    items: Array.from({ length: 8 }, (_, k) => ({ index: k, templateId: `T${k}`, title: `Ex ${k}`, ruleKind: "double", changed: true, before: sets, after: sets, reason: "Did 10, 10, 10 at 60 kg (range 8-12).", prevState: {}, nextState: {}, done: [{ weight_kg: 60, reps: 10 }] })),
    edits: [],
  } as ChangeRecord;
}

export async function bench(label: string) {
  const mem = new MemoryKV();
  setKV(mem);
  for (let i = 0; i < 300; i++) await saveChange(change(i)); // ~10 months of 1 workout/day
  const slow = new SlowKV(mem);
  setKV(slow);
  for (const [name, n] of [["dashboard (40)", 40], ["progress (500)", 500]] as const) {
    slow.ops = 0;
    const t = Date.now();
    const out = await listChanges("U", n);
    console.log(`${label} ${name}: ${out.length} changes, ${slow.ops} storage requests, ${Date.now() - t} ms`);
  }
}
if (process.argv[1]?.endsWith("latency.ts")) bench("now");
