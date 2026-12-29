import { summarize } from "@/lib/progress";
import { requireUser } from "@/lib/session";
import { listChanges } from "@/lib/store";
import ProgressView from "./ProgressView";

export const dynamic = "force-dynamic";
export const metadata = { title: "Progress, NextSet" };

export default async function Progress() {
  const user = await requireUser();
  const summary = summarize(await listChanges(user.userId, 300), user.units);
  return (
    <>
      <h1>Progress</h1>
      <ProgressView summary={summary} units={user.units} />
    </>
  );
}
