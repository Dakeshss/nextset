import Link from "next/link";
import { summarize } from "@/lib/progress";
import { requireUser } from "@/lib/session";
import { listChanges } from "@/lib/store";
import ProgressView from "./ProgressView";

export const dynamic = "force-dynamic";

export default async function Progress() {
  const user = await requireUser();
  const summary = summarize(await listChanges(user.userId, 300), user.units);
  return (
    <div className="stack">
      <div className="row">
        <div>
          <h1 style={{ fontSize: "2rem", marginBottom: 4 }}>Progress</h1>
          <div className="muted">Where you hit your NextSet, exercise by exercise.</div>
        </div>
        <Link className="btn small" href="/dashboard">
          Dashboard
        </Link>
      </div>
      <ProgressView summary={summary} units={user.units} />
    </div>
  );
}
