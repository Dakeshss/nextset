import { syncUser } from "./process";
import { getKV, getUser, listUserIds, type UserRecord } from "./store";

/** Has it been long enough to look for missed workouts again? (2 minutes) */
export const syncDue = (u: Pick<UserRecord, "lastSyncAt">) => !u.lastSyncAt || Date.now() - Date.parse(u.lastSyncAt) > Number(process.env.NEXTSET_SYNC_EVERY_MS ?? 120_000);

/**
 * Safety net for missed webhooks. Scheduled functions get about 30 s, so each
 * run works through as many users as fit (8 at a time), remembers where it
 * stopped, and the next run carries on from there. Webhooks do the real work;
 * this only catches what they missed.
 */
const BUDGET_MS = 22_000;
const CONCURRENCY = 8;

export async function runSync(now = Date.now): Promise<{ synced: number; visited: number; total: number }> {
  const started = now();
  const kv = getKV();
  const ids = await listUserIds();
  if (!ids.length) return { synced: 0, visited: 0, total: 0 };
  const cursor = (await kv.get<{ next: number }>("sync/cursor"))?.value.next ?? 0;
  let i = cursor % ids.length;
  let synced = 0;
  let visited = 0;
  const worker = async () => {
    while (visited < ids.length && now() - started < BUDGET_MS) {
      const id = ids[(i + visited) % ids.length];
      visited++;
      try {
        const u = await getUser(id);
        if (!u || u.disconnected || !u.setupDone) continue;
        await syncUser(id);
        synced++;
      } catch (e) {
        console.error("sync failed", id, e);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  i = (i + visited) % ids.length;
  await kv.set("sync/cursor", { next: i, at: new Date().toISOString() });
  console.log(`sync: visited ${visited}/${ids.length} users, synced ${synced}, next start ${i}`);
  return { synced, visited, total: ids.length };
}

