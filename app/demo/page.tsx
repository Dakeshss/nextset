import Link from "next/link";
import { demoChanges } from "@/lib/demo";
import { summarize } from "@/lib/progress";
import ProgressView from "../progress/ProgressView";

export const metadata = { title: "Example progress - NextSet" };

export default function Demo() {
  const summary = summarize(demoChanges());
  return (
    <div className="stack">
      <div className="notice">
        Example only: six weeks of made-up training run through NextSet&apos;s real rules engine. <a href="/api/oauth/start">Connect Hevy</a> to see your own.
      </div>
      <div className="row">
        <div>
          <h1 style={{ fontSize: "2rem", marginBottom: 4 }}>Progress</h1>
          <div className="muted">Where you hit your NextSet, exercise by exercise.</div>
        </div>
        <Link className="btn small" href="/">
          Home
        </Link>
      </div>
      <ProgressView summary={summary} units="kg" />
    </div>
  );
}
