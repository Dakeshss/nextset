import type { Config } from "@netlify/functions";
import { syncUser } from "../../lib/process";
import { getUser, listUserIds } from "../../lib/store";

/**
 * Safety net: every hour, catch up on any workout whose webhook we missed.
 * Scheduled functions have about 30 s, so stop early and continue next run.
 */
export default async () => {
  const started = Date.now();
  const ids = await listUserIds();
  const users = (await Promise.all(ids.map(getUser))).filter((u) => u && !u.disconnected && u.setupDone);
  users.sort((a, b) => (a!.lastSyncAt ?? "").localeCompare(b!.lastSyncAt ?? ""));
  let done = 0;
  for (const u of users) {
    if (Date.now() - started > 22_000) break;
    try {
      await syncUser(u!.userId);
      done++;
    } catch (e) {
      console.error("sync failed", u!.userId, e);
    }
  }
  console.log(`synced ${done}/${users.length} users`);
};

export const config: Config = { schedule: "@hourly" };
