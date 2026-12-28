import { NOTE_PREFIX, noteList } from "./routine";
import type { RoutineExercise, Workout, WorkoutExercise } from "./types";

/**
 * Answering NextSet from inside Hevy. A few plain words typed into an
 * exercise's note during a workout change what NextSet does with that
 * exercise. Fixed phrases, no AI, so the same words always do the same thing.
 */
export type Reply = "hurt" | "deload" | "heavy" | "offday" | "hold" | "easy";

/** In order of caution: if a note says two things, the safer one wins. */
const PHRASES: Array<[Reply, RegExp]> = [
  ["hurt", /\b(hurts?|hurting|pain|painful|injur(?:y|ed)|tweaked)\b(?![- ]?free)/gi],
  ["deload", /\bdeload\b/gi],
  ["heavy", /\btoo heavy\b/gi],
  ["offday", /\b(off day|bad day|bad sleep|no sleep|slept (?:badly|bad|poorly|terribly)|sick|unwell|hung ?over|short on time|ran out of time|no time|rushed)\b/gi],
  ["hold", /^\s*(hold|hold (?:the )?weight|same (?:again|weight)|keep (?:the )?(?:weight|same)|stay)\s*[.!]*\s*$/gi],
  ["easy", /\btoo (?:easy|light)\b|\b(?:felt|was|feels) (?:really |very |so |super )?(?:easy|light)\b|^\s*easy\s*[.!]*\s*$/gi],
];

/** "no pain", "didn't hurt", "not too heavy": the opposite of what the word says. */
const DENIED = /\b(?:no|not|never|without|zero|nothing|hardly|don'?t|didn'?t|doesn'?t|isn'?t|wasn'?t|stopped|no longer)\b[^.,;!?]{0,14}$/i;

export function readReply(text: string): Reply | null {
  for (const line of [text]) {
    for (const [reply, re] of PHRASES) {
      for (const m of line.matchAll(re)) {
        // "no sleep" and "no time" carry their own "no".
        if (!DENIED.test(line.slice(0, m.index))) return reply;
      }
    }
  }
  return null;
}

const mine = (n: string) => n.trim().startsWith(NOTE_PREFIX);
/** The lifter's own standing notes on an exercise (NextSet's left out). */
export const standingNotes = (e: Pick<RoutineExercise, "notes" | "pinned_notes">) =>
  noteList(e)
    .flatMap((n) => n.split("\n"))
    .map((l) => l.trim())
    .filter((l) => l && !mine(l));

/** NextSet's own note on an exercise, as it stands in the routine. */
export const ourNotes = (e: Pick<RoutineExercise, "notes" | "pinned_notes">) =>
  noteList(e)
    .flatMap((n) => n.split("\n"))
    .map((l) => l.trim())
    .filter(mine);

/**
 * What the lifter typed on this exercise during the workout. Hevy copies the
 * routine's notes into every workout, so anything that was already there
 * (their cues, NextSet's own note) is ignored, or a standing "keep it pain
 * free" would be read as a new message every time.
 */
export function typedNotes(done: WorkoutExercise, known: string[], ours: string[] = []): string[] {
  const had = new Set(known.map((k) => k.trim()));
  const out: string[] = [];
  for (const line of noteList(done).flatMap((n) => n.split("\n"))) {
    const l = line.trim();
    if (!l || had.has(l)) continue;
    if (mine(l)) {
      // Typed straight onto the end of NextSet's own note.
      const note = ours.find((o) => l.startsWith(o));
      if (note) out.push(l.slice(note.length).trim());
      continue;
    }
    // Added to the end of a note that was already there.
    const base = known.find((k) => k.length > 3 && l.startsWith(k.trim()));
    out.push(base ? l.slice(base.trim().length).trim() : l);
  }
  return out.filter(Boolean);
}

/** A reply on this exercise, or an off day mentioned in the workout's description. */
export function replyFor(done: WorkoutExercise, known: string[], workout: Pick<Workout, "description">, ours: string[] = []): Reply | null {
  for (const t of typedNotes(done, known, ours)) {
    const r = readReply(t);
    if (r) return r;
  }
  return workout.description && readReply(workout.description) === "offday" ? "offday" : null;
}

/** What to tell people they can type, and what happens. */
export const REPLY_HELP: Array<{ reply: Reply; say: string; does: string }> = [
  { reply: "hurt", say: "hurt", does: "Holds the weight and doesn't count the session" },
  { reply: "heavy", say: "too heavy", does: "Takes the weight down one step" },
  { reply: "easy", say: "too easy", does: "Goes up early, or up two steps if you hit everything" },
  { reply: "offday", say: "slept badly", does: "Doesn't count a bad session as a miss" },
  { reply: "deload", say: "deload", does: "Takes 10% off next time" },
  { reply: "hold", say: "hold", does: "Keeps the weight, whatever your reps say" },
];
