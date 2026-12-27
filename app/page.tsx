import Link from "next/link";
import { currentUserId } from "@/lib/session";
import TrySimulator from "./components/TrySimulator";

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
          <div className="eyebrow">Progressive overload for Hevy, done for you</div>
          <h1>Never work out what to lift next.</h1>
          <p className="lead">
            Save a workout in Hevy and NextSet writes your next weights and reps straight into that routine. No second app to open at the gym: the target is already in Hevy, with a note saying why.
          </p>
          <ul className="ticks">
            <li>Tracks left and right separately, which Hevy can&apos;t</li>
            <li>Six progression rules, picked per exercise</li>
            <li>Every change explained, undo in one tap</li>
          </ul>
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
            <a className="btn big" href="#try">
              Try it now
            </a>
          </div>
          <div className="muted small" style={{ marginTop: 10 }}>
            Free · No Hevy Pro needed · About 60 seconds to set up · <Link href="/demo">See 6 weeks of progress</Link>
          </div>
        </div>
        <div id="try">
          <TrySimulator />
        </div>
      </div>

      <section>
        <h2>What makes it different</h2>
        <div className="features">
          <div className="card">
            <b>Helps your weaker side catch up</b>
            <p className="muted small">Add a single-arm or single-leg exercise twice and NextSet treats it as left and right. Each side earns its own progress, the stronger one waits, and you watch the gap close.</p>
          </div>
          <div className="card">
            <b>Writes into Hevy</b>
            <p className="muted small">Your next session is already set when you open the routine. Apps that only suggest a target still leave you copying numbers across.</p>
          </div>
          <div className="card">
            <b>Eases you back after time off</b>
            <p className="muted small">Holiday, exams or a cold: after two weeks away your weights drop a little before you return, then climb back in bigger steps. Undo it or turn it off any time.</p>
          </div>
          <div className="card">
            <b>Acknowledges every session</b>
            <p className="muted small">Each exercise you log gets a note: weight up, or &quot;+3 reps on last time. Keep 53 kg and aim for 12, 9, 9&quot;. Even a hold shows what you gained.</p>
          </div>
          <div className="card">
            <b>Safe by design</b>
            <p className="muted small">Preview before anything is written, undo any change, approve changes first if you prefer. A rough day counts as an off day, not a miss, and a guard refuses any jump that looks like a typo.</p>
          </div>
          <div className="card">
            <b>Warm-ups keep up</b>
            <p className="muted small">When your working weight changes, your warm-up sets scale with it, rounded to your plates. Your warm-up ladder keeps its shape.</p>
          </div>
          <div className="card">
            <b>See where you hit it</b>
            <p className="muted small">The Progress page shows every session as hit, held or deload, with your target weight and estimated 1RM over time.</p>
          </div>
          <div className="card">
            <b>A green light in Hevy</b>
            <p className="muted small">Managed routines show 🟢 in your Hevy routine list, 🟡 when a change waits for your OK.</p>
          </div>
          <div className="card">
            <b>Weights your gym really has</b>
            <p className="muted small">Enter a machine&apos;s pin weights and NextSet moves to the next real one (52 → 59 kg). It also learns the weights you log, so odd dumbbells come out right.</p>
          </div>
          <div className="card">
            <b>Never misses a session</b>
            <p className="muted small">Hevy tells NextSet the moment you save. If that ever fails, opening NextSet or the hourly check picks the workout up.</p>
          </div>
        </div>
      </section>

      <section>
        <h2>A suggestion vs a finished routine</h2>
        <table className="rules">
          <thead>
            <tr>
              <th></th>
              <th>App that only suggests</th>
              <th>NextSet</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><b>Where the target lives</b></td>
              <td className="muted">In another app or site</td>
              <td>In your Hevy routine</td>
            </tr>
            <tr>
              <td><b>What you do after a workout</b></td>
              <td className="muted">Open it, read the advice, update Hevy yourself</td>
              <td>Nothing</td>
            </tr>
            <tr>
              <td><b>Warm-ups, deloads, left and right</b></td>
              <td className="muted">You type them into Hevy</td>
              <td>Already typed in</td>
            </tr>
            <tr>
              <td><b>If you disagree</b></td>
              <td className="muted">Ignore the advice</td>
              <td>Undo in one tap, or approve changes first</td>
            </tr>
          </tbody>
        </table>
      </section>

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

      <section id="test">
        <h2>How to test NextSet</h2>
        <ol className="steps">
          <li>
            <b>No account needed:</b> <span className="muted">use the simulator above (try &quot;take 4 weeks off&quot; too), then open <Link href="/demo">the example Progress page</Link> (six weeks of training run through the real engine, including a left/right pair).</span>
          </li>
          <li>
            <b>With your Hevy account:</b> <span className="muted">press Connect Hevy, tick a routine, and save a workout started from it. Open the routine in Hevy again: the weights and a &quot;NextSet:&quot; note are already there, and the dashboard shows the change with Undo.</span>
          </li>
          <li>
            <b>Try a left/right pair:</b> <span className="muted">add the same exercise twice to a routine (first = left, second = right) and log different reps on each.</span>
          </li>
          <li>
            <b>Something not working?</b> <span className="muted">The dashboard&apos;s Sync now picks up any workout Hevy didn&apos;t send. Source code and tests: <a href="https://github.com/Dakeshss/nextset">github.com/Dakeshss/nextset</a>.</span>
          </li>
        </ol>
      </section>

      <section>
        <h2>Questions</h2>
        <details>
          <summary>Do I need Hevy Pro?</summary>
          <p className="muted">No. NextSet uses Hevy&apos;s official connection for apps, which works on free accounts.</p>
        </details>
        <details>
          <summary>Will it mess up my routines?</summary>
          <p className="muted">It only changes the weights and reps of working sets (and warm-up weights in step, unless you switch that off), adds one &quot;NextSet:&quot; note per exercise and a 🟢 to the routine name. Supersets, rest times, folders and your own notes stay as they are. Every change is saved first so you can undo it.</p>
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
