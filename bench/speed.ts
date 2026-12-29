// What a lifter waits for, with realistic delays on every storage and Hevy request.
// Run: npx tsx bench/speed.ts        (the numbers are simulated; the code paths are the real ones)
import { HevyClient } from "../lib/hevy";
import { pool } from "../lib/pool";
import { buildRoutineRules, setRoutineStatus } from "../lib/process";
import { encrypt } from "../lib/crypto";
import { getRules, getUser, listChanges, MemoryKV, saveUser, setKV, updateRules, type KV, type UserRecord } from "../lib/store";
import type { Routine } from "../lib/types";

const STORAGE = 50, HEVY = 250; // ms per request
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
class SlowKV implements KV {
  constructor(private inner: KV) {}
  async get<T>(k: string) { await wait(STORAGE); return this.inner.get<T>(k); }
  async set(k: string, v: unknown, o?: any) { await wait(STORAGE); return this.inner.set(k, v, o); }
  async delete(k: string) { await wait(STORAGE); return this.inner.delete(k); }
  async list(p: string) { await wait(STORAGE); return this.inner.list(p); }
}
const NAMES = Array.from({ length: 45 }, (_, i) => `T${i}`);
const routines: Routine[] = Array.from({ length: 10 }, (_, r) => ({ id: `R${r}`, title: `Routine ${r}`, exercises: Array.from({ length: 7 }, (_, i) => ({ index: i, title: `Lift ${i}`, exercise_template_id: NAMES[(r * 5 + i) % 45], superset_id: null, rest_seconds: 90, notes: null, sets: [{ type: "normal", weight_kg: 50, reps: 8 }] })) }) as Routine);
let hevyCalls = 0;
globalThis.fetch = (async (url: any, init: any = {}) => {
  hevyCalls++;
  await wait(HEVY);
  const u = new URL(String(url)), json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": "application/json" } });
  const id = decodeURIComponent(u.pathname.split("/").pop()!);
  if (u.pathname.includes("exercise_templates")) return json({ id, title: id, type: "weight_reps", equipment: "machine", primary_muscle_group: "chest" });
  if (init.method === "PUT") return json({ routine: routines.find((r) => r.id === id) });
  if (u.pathname.endsWith("/routines")) return json({ page: 1, page_count: 1, routines });
  if (u.pathname.includes("/routines/")) return json({ routine: routines.find((r) => r.id === id) });
  return json({ page: 1, page_count: 1, events: [], workouts: [] });
}) as typeof fetch;
const time = async (label: string, fn: () => Promise<unknown>) => { hevyCalls = 0; const t = performance.now(); await fn(); console.log(`${label}: ${((performance.now() - t) / 1000).toFixed(2)} s, ${hevyCalls} Hevy requests`); };

async function main() {
const mem = new MemoryKV();
setKV(mem);
await saveUser({ userId: "U", username: "x", profilePic: null, tokens: encrypt(JSON.stringify({ access: "a", refresh: "b", expiresAt: Date.now() + 9e8 })), units: "kg", askFirst: false, connectedAt: new Date().toISOString(), setupDone: true } as UserRecord);
setKV(new SlowKV(mem));
const client = new HevyClient("U");
await time("Setup, 10 routines of 7 exercises", async () => {
  const all = await client.listRoutines();
  const built = await pool(all, 5, (r) => buildRoutineRules(client, r, undefined, "kg"));
  await updateRules("U", (rec) => { for (const b of built) rec.routines[b.routineId] = b; });
  await setRoutineStatus("U", { on: built.map((b) => b.routineId), off: [] }, client, all);
});
await time("Home, until something is on screen", () => Promise.all([getUser("U"), getRules("U"), listChanges("U", 300)]));
}
main();
