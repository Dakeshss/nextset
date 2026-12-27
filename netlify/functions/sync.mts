import type { Config } from "@netlify/functions";
import { runSync } from "../../lib/sync";

export default async () => {
  await runSync();
};

export const config: Config = { schedule: "@hourly" };
