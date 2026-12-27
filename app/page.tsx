import Link from "next/link";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

const RULES = [
  ["Double progression", "Every set reaches the top of your rep range, so add weight and drop back to the bottom.", "Hypertrophy, PPL"],
  ["Linear", "Every set hits the target reps, so add weight. Three misses in a row: deload 10%.", "5x5, beginner programs"],
  ["RPE target", "Logged RPE well under target, add weight. Well over, take some off.", "Autoregulated training"],
  ["Top set + back-offs", "Progress the top set; back-off sets follow at a % of it.", "Powerlifting style"],
  ["GZCLP", "T1 5x3 → 6x2 → 10x1 and T2 3x10 → 3x8 → 3x6, with resets.", "GZCLP"],
  ["Hold", "Never touched. For accessories you run by feel.", "Anything"],
];

// Fixed messages only: never print text taken from the URL.
const SIGNIN_ERRORS: Record<string, string> = {
  cancelled: "You cancelled the connection.",
  hevy: "Hevy returned an error. Please try again.",
  expired: "Sign-in expired. Please try again.",
  failed: "Could not finish connecting to Hevy. Please try again.",
};

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  let signedIn = false;
  try {
    signedIn = !!(await currentUserId());
  } catch {
    signedIn = false;
  }
  return (
    <>
      {sp.error && <div className="notice err">{SIGNIN_ERRORS[String(sp.error)] ?? SIGNIN_ERRORS.failed}</div>}
      {sp.deleted && <div className="notice ok">All your NextSet data has been deleted. To remove access fully, disconnect NextSet in your Hevy settings too.</div>}
      {sp.signin && <div className="notice">Connect your Hevy account to continue.</div>}

      <div className="hero hero-grid">
        <div>
          <div className="eyebrow">For Hevy users with their own program</div>
          <h1>Your routine, always one session ahead.</h1>
          <p className="lead">
            Save a workout in Hevy. NextSet writes your next weights and reps into that routine within seconds, using the progression rule you pick for each exercise. Every change explains itself, and you can undo anything in one tap.
          </p>
          <div className="cta-row">
            {signedIn ? (
              <Link className="btn primary big" href="/dashboard">
                Open dashboard
              </Link>
            ) : (
              <a className="btn primary big" href="/api/oauth/start">
                Connect Hevy
              </a>
            )}
            <Link className="btn big" href="/demo">
              See an example
            </Link>
          </div>
          <div className="muted small" style={{ marginTop: 10 }}>
            Free · No Hevy Pro needed · About 60 seconds to set up
          </div>
        </div>
        <div className="phone" aria-label="Example of an updated Hevy routine">
          <div className="muted small">Push A · after Monday&apos;s session</div>
          <div className="ex" style={{ marginTop: 6 }}>
            Bench Press (Barbell)
          </div>
          <table>
            <thead>
              <tr>
                <th>Set</th>
                <th>kg</th>
                <th>Reps</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>W</td>
                <td>40</td>
                <td>8</td>
              </tr>
              {[1, 2, 3].map((n) => (
                <tr key={n}>
                  <td>{n}</td>
                  <td>
                    <span style={{ color: "var(--muted)", textDecoration: "line-through", marginRight: 6 }}>60</span>
                    <b style={{ color: "var(--accent)" }}>62.5</b>
                  </td>
                  <td>8-12</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="note">NextSet: Did 12, 12, 12 at 60 kg (range 8-12). Top of the range on every set. Next: 62.5 kg for 8+ reps.</div>
        </div>
      </div>

      <section>
        <h2>How it works</h2>
        <ol className="steps">
          <li>
            <b>Connect Hevy.</b> <span className="muted">One tap. NextSet asks to read workouts and exercises and to edit routines, nothing else.</span>
          </li>
          <li>
            <b>Pick your routines.</b> <span className="muted">A rule is guessed for every exercise from how it&apos;s set up. A rep range becomes double progression, fixed reps become linear. Change any of them.</span>
          </li>
          <li>
            <b>Train as normal.</b> <span className="muted">When you save a workout, Hevy tells NextSet. Your routine is updated before you&apos;ve left the gym.</span>
          </li>
          <li>
            <b>Stay in control.</b> <span className="muted">See every change as before and after. Undo it, or switch on &quot;ask me first&quot; to approve changes before they&apos;re made.</span>
          </li>
        </ol>
      </section>

      <section>
        <h2>Six progression rules</h2>
        <table className="rules">
          <thead>
            <tr>
              <th>Rule</th>
              <th>What it does</th>
              <th>Good for</th>
            </tr>
          </thead>
          <tbody>
            {RULES.map(([a, b, c]) => (
              <tr key={a}>
                <td>
                  <b>{a}</b>
                </td>
                <td className="muted">{b}</td>
                <td className="muted">{c}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small" style={{ marginTop: 12 }}>
          Weights round to real plates: 2.5 kg or 5 lb on barbells, 2 kg dumbbells, and 5 kg jumps for lower-body barbell lifts, all adjustable. If an exercise hasn&apos;t improved in three sessions, NextSet flags it and suggests a deload. It never changes anything by itself for a stall.
        </p>
      </section>

      <section>
        <h2>Questions</h2>
        <details>
          <summary>Do I need Hevy Pro?</summary>
          <p className="muted">No. NextSet uses Hevy&apos;s official connection for apps, which works on free accounts.</p>
        </details>
        <details>
          <summary>Will it mess up my routines?</summary>
          <p className="muted">It only changes weights and reps of working sets, plus one &quot;NextSet:&quot; line in the exercise note. Warm-ups, supersets, rest times and your own notes stay as they are. Every change is saved first so you can undo it.</p>
        </details>
        <details>
          <summary>How is this different from Hevy Trainer?</summary>
          <p className="muted">Trainer builds a program for you. NextSet progresses the program you already run: your PPL, GZCLP, 5/3/1 template or your coach&apos;s plan.</p>
        </details>
        <details>
          <summary>What happens to my data?</summary>
          <p className="muted">
            NextSet stores your Hevy connection, your rule settings and a history of its own changes. It never sells or shares data and never uses it to train AI. One button deletes everything. <Link href="/privacy">Privacy details</Link>.
          </p>
        </details>
      </section>
    </>
  );
}
