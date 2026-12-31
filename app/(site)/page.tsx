import Link from "next/link";
import { Suspense } from "react";
import ConnectButton from "../components/ConnectButton";
import Comeback from "../components/landing/Comeback";
import LandingNotice from "../components/LandingNotice";
import Plate from "../components/Plate";
import Replies from "../components/landing/Replies";
import Sides, { type SideFrame } from "../components/landing/Sides";
import StackDemo from "../components/landing/StackDemo";
import Story from "../components/landing/Story";
import TrySimulator from "../components/TrySimulator";
import { demoPair } from "@/lib/demo";
import "./landing.css";

// Built once and served ready-made, so nothing here may depend on who is visiting:
// ConnectButton and LandingNotice fill those parts in from the browser.

const TAKES = [
  ["Training without routines", "My lifts has your next target for every exercise you log, from the first minute, using the workouts already in Hevy."],
  ["Which plates to load", "“Load 20 + 1.25 a side” is right there in the note, for every barbell lift that moves."],
  ["Warm-ups that keep up", "When your working weight changes, the warm-up sets move with it."],
  ["Odd dumbbells", "It learns the sizes your gym has from your log, so 22 kg goes to 24, not to a 23 that isn't on the rack."],
  ["Bad days", "A session far below your last one doesn't count against you."],
  ["Deloads", "Keep missing your target and it takes 10% off, then builds you back up."],
  ["Getting stuck", "No progress in three sessions? Choose to drop back, widen the rep range or keep going, and it's written into Hevy for you."],
  ["Changing your mind", "Undo any update in one tap. Or have NextSet ask before it changes anything."],
  ["Edits in Hevy", "Swap, add or reorder exercises whenever you like. NextSet follows, and each lift keeps its progress."],
];

const RULES = [
  ["Double progression", "Fill the rep range on every set, then add weight", "Building muscle, PPL"],
  ["Linear", "Hit the reps on every set, then add weight", "5x5, first year of lifting"],
  ["RPE target", "Up when it felt easier than planned, down when it felt harder", "Training by feel"],
  ["Top set and back-offs", "One heavy set moves, the lighter ones follow", "Powerlifting"],
  ["GZCLP", "5x3 to 6x2 to 10x1 and 3x10 to 3x8 to 3x6, with resets", "GZCLP"],
  ["Hold", "Never touched", "Anything you run by feel"],
];

export default function Home() {
  const frames: SideFrame[] = demoPair();
  return (
    <>
      <div className="wrap hero">
        <Suspense fallback={null}>
          <LandingNotice />
        </Suspense>
        <h1>Never work out what to lift next</h1>
        <div className="hero-say">
          <p className="lead">Save a workout in Hevy. NextSet puts your next weights and reps straight into that routine, with a note saying why.</p>
          <div>
            <div className="cta-row">
              <ConnectButton />
              <Link className="btn big" href="/demo">
                Look around first
              </Link>
            </div>
            <p className="muted small cta-note">Free, no Hevy Pro needed, about a minute to set up.</p>
          </div>
        </div>
        <div id="try">
          <TrySimulator />
        </div>
      </div>

      <Story />

      <section className="part">
        <div className="wrap">
          <h2>Answer it without leaving Hevy</h2>
          <p className="lead">Something hurt? Weight too heavy? Type it on the exercise while you train. NextSet reads it, acts on it and writes back.</p>
          <Replies />
        </div>
      </section>

      <section className="part">
        <div className="wrap split flip">
          <div>
            <h2>Every machine is different, so show it yours</h2>
            <p className="lead">Take a photo of the weight stack. NextSet reads the numbers, works out the ones behind the pin, and only picks weights that machine has. The photo never leaves your phone.</p>
          </div>
          <StackDemo />
        </div>
      </section>

      <section className="part">
        <div className="wrap split">
          <div>
            <h2>Your weaker side sets the pace</h2>
            <p className="lead">Hevy has no left and right. Add a single-arm or single-leg exercise twice and NextSet tracks each side on its own. The stronger one waits, so the gap closes.</p>
          </div>
          <Sides frames={frames} />
        </div>
      </section>

      <section className="part">
        <div className="wrap split flip">
          <div>
            <h2>Take the holiday, it&apos;ll be ready</h2>
            <p className="lead">After two weeks away your weights drop before your first session back, then climb in bigger jumps, because you&apos;ve lifted them before.</p>
          </div>
          <Comeback />
        </div>
      </section>

      <section className="part">
        <div className="wrap">
          <h2>It also takes care of</h2>
          <ul className="takes">
            {TAKES.map(([a, b]) => (
              <li key={a}>
                <b>{a}</b>
                <span>{b}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="part">
        <div className="wrap">
          <h2>Keep the program you already run</h2>
          <p className="lead">NextSet picks a rule for each exercise from how you&apos;ve set it up. Change any of them.</p>
          <table className="vs">
            <thead>
              <tr>
                <th>Rule</th>
                <th>What happens</th>
                <th>Made for</th>
              </tr>
            </thead>
            <tbody>
              {RULES.map(([a, b, c]) => (
                <tr key={a}>
                  <th style={{ color: "var(--text)", fontWeight: 650 }}>{a}</th>
                  <td>{b}</td>
                  <td style={{ fontWeight: 450 }} className="muted">
                    {c}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="part">
        <div className="wrap">
          <h2>Advice is still homework</h2>
          <table className="vs">
            <thead>
              <tr>
                <th>What happens</th>
                <th>An app that suggests</th>
                <th>NextSet</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>Your next target is</th>
                <td>In another app</td>
                <td>In your Hevy routine</td>
              </tr>
              <tr>
                <th>After a workout you</th>
                <td>Read the advice, then edit every set</td>
                <td>Go home</td>
              </tr>
              <tr>
                <th>If something hurt you</th>
                <td>Open the app and tell it</td>
                <td>Type “hurt” in Hevy</td>
              </tr>
              <tr>
                <th>If you disagree you</th>
                <td>Ignore it</td>
                <td>Undo in one tap</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="part" id="test">
        <div className="wrap split" style={{ alignItems: "start" }}>
          <div>
            <h2>Try it properly in two minutes</h2>
            <p className="lead">For judges and anyone else who wants to poke at it.</p>
          </div>
          <div className="faq">
            <details open>
              <summary>Without a Hevy account</summary>
              <p>
                Use the plate at the top of this page, then open <Link href="/demo">the full demo</Link>. It&apos;s the real app with six weeks of made-up training. Press “Finish the next workout” and watch it update.
              </p>
            </details>
            <details>
              <summary>With your Hevy account</summary>
              <p>Connect, tick a routine and save a workout you started from it. Open that routine in Hevy again: the new weights, the note and the green dot are there. NextSet&apos;s home page shows the same change with Undo.</p>
            </details>
            <details>
              <summary>Left and right</summary>
              <p>Put the same exercise in a routine twice. The first is your left side, the second your right. Log different reps on each.</p>
            </details>
            <details>
              <summary>If a workout doesn&apos;t show up</summary>
              <p>
                Open NextSet&apos;s home page and it checks Hevy for anything it missed. The code and tests are on <a href="https://github.com/Dakeshss/nextset">GitHub</a>.
              </p>
            </details>
          </div>
        </div>
      </section>

      <section className="part">
        <div className="wrap split" style={{ alignItems: "start" }}>
          <h2>Questions</h2>
          <div className="faq">
            <details>
              <summary>Do I need Hevy Pro?</summary>
              <p>No. NextSet uses Hevy&apos;s official connection for apps, which works on free accounts.</p>
            </details>
            <details>
              <summary>Do I need to use routines?</summary>
              <p>No. My lifts shows your next target for every exercise you log, however you built the workout. Hevy only lets apps fill in routines, so in a workout you make up as you go, you type the weight in yourself.</p>
            </details>
            <details>
              <summary>Will it mess up my routines?</summary>
              <p>It changes the weights and reps of your working sets, moves warm-ups with them, adds one note per exercise that starts with “NextSet:”, and puts a green dot after the routine&apos;s name. Supersets, rest times, folders and your own notes stay as they are. Every routine is saved first, so you can undo it.</p>
            </details>
            <details>
              <summary>How is this different from Hevy Trainer?</summary>
              <p>Trainer builds a program for you. NextSet moves the one you already have forward: your PPL, your 5x5 or your coach&apos;s plan.</p>
            </details>
            <details>
              <summary>What happens to my data?</summary>
              <p>
                NextSet keeps your Hevy connection, your settings, a history of its own changes and the sets from your last 60 workouts. It&apos;s never sold, shared or used to train AI, and one button deletes all of it. <Link href="/privacy">Read the details</Link>.
              </p>
            </details>
          </div>
        </div>
      </section>

      <section className="last">
        <div className="wrap">
          <div>
            <h2>Fill the plate, go up</h2>
            <div className="cta-row">
              <ConnectButton />
              <Link className="btn big" href="/demo">
                Look around first
              </Link>
            </div>
          </div>
          <Plate fills={[1, 1, 1]} value="62.5" unit="kg" foot="8 to 12 reps" label="" />
        </div>
      </section>
    </>
  );
}
