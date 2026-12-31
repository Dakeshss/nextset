import { summarize } from "@/lib/progress";
import { requireUserWith, viewerTz } from "@/lib/session";
import { listChanges } from "@/lib/store";
import ProgressView from "./ProgressView";

export const dynamic = "force-dynamic";
export const metadata = { title: "Progress, NextSet" };

export default async function Progress() {
  const [user, history] = await requireUserWith((id) => listChanges(id, 300));
  const summary = summarize(history, user.units);
  const tz = await viewerTz();
  return (
    <>
      <h1>Progress</h1>
      <ProgressView summary={summary} units={user.units} tz={tz} />
    </>
  );
}
