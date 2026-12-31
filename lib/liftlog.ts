import { createHash } from "node:crypto";
import type { HevyClient } from "./hevy";
import { habit, WORKOUTS_KEPT, type LiftsRecord, type LoggedWorkout } from "./lifts";
import { pool } from "./pool";
import { ourNotes, readReply } from "./replies";
import { noteList } from "./routine";
import { getLifts, updateLifts } from "./store";
import type { Workout, WorkoutExercise } from "./types";

const isWorking = (s: { type?: string }) => !s.type || s.type === "normal" || s.type === "failure";
const endOf = (w: Workout) => Date.parse(w.end_time ?? w.start_time ?? w.created_at ?? "") || 0;

/** A word to NextSet in an exercise's note. Only the answer is kept, plus a fingerprint of a longer note. */
function heard(e: WorkoutExercise): { reply?: LoggedWorkout["lifts"][0]["reply"]; said?: string } {
  const ours = new Set(ourNotes(e));
  for (const line of noteList(e).flatMap((n) => n.split("\n")).map((l) => l.trim())) {
    if (!line || ours.has(line)) continue;
    const reply = readReply(line);
    // "too heavy" is an answer every time. "Keep elbows in or it hurts" on every session is a cue.
    if (reply) return line.length <= 24 ? { reply } : { reply, said: createHash("sha256").update(line).digest("hex").slice(0, 12) };
  }
  return {};
}

/** What My lifts keeps of a workout: which lifts, the weight and reps of each working set, and when. */
export function compact(w: Workout): LoggedWorkout {
  return {
    id: w.id,
    at: endOf(w),
    ...(w.routine_id ? { routineId: w.routine_id } : {}),
    lifts: (w.exercises ?? [])
      .map((e) => ({ t: e.exercise_template_id, title: e.title ?? "", sets: (e.sets ?? []).filter((s) => isWorking(s) && (s.reps ?? 0) > 0).map((s) => ({ kg: s.weight_kg ?? null, reps: s.reps! })), ...heard(e) }))
      .filter((l) => l.t && l.sets.length),
  };
}

/** Put new, edited and deleted workouts into the log. Doing it twice changes nothing. */
export function merge(rec: LiftsRecord, events: Array<{ type?: string; id?: string; workout?: Workout }>): number {
  const before = JSON.stringify(rec.workouts);
  const byId = new Map(rec.workouts.map((w) => [w.id, w]));
  // Events come newest first, so the oldest news goes in first.
  for (const e of [...events].reverse()) {
    if (e.workout?.id && Array.isArray(e.workout.exercises)) byId.set(e.workout.id, compact(e.workout));
    else if (e.type === "deleted" && e.id) byId.delete(e.id);
  }
  const all = [...byId.values()].filter((w) => w.at > 0 && w.lifts.length).sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
  rec.workouts = all.slice(0, WORKOUTS_KEPT);
  for (const w of rec.workouts) for (const l of w.lifts) l.title ||= rec.info[l.t]?.title ?? "Exercise";
  // A long note that was there the session before too is a standing cue, not news.
  rec.workouts.forEach((w, i) => {
    for (const l of w.lifts) {
      if (!l.said) continue;
      const older = rec.workouts.slice(i + 1).flatMap((x) => x.lifts).find((x) => x.t === l.t);
      if (older?.said === l.said) delete l.reply;
    }
  });
  for (const t of new Set(rec.workouts.flatMap((w) => w.lifts.map((l) => l.t)))) rec.goals[t] ??= habit(rec.workouts.flatMap((w) => w.lifts.filter((l) => l.t === t).slice(0, 1).map((l) => l.sets)));
  return JSON.stringify(rec.workouts) === before ? 0 : 1;
}

/** Names and equipment for exercises the log hasn't seen before. */
async function learn(client: HevyClient, known: LiftsRecord["info"], workouts: LoggedWorkout[]) {
  const ids = [...new Set(workouts.flatMap((w) => w.lifts.map((l) => l.t)))].filter((t) => !known[t]);
  const found: LiftsRecord["info"] = {};
  await pool(ids, 6, async (id) => {
    const t = await client.getTemplate(id);
    if (t) found[id] = { title: t.title, type: t.type, equipment: t.equipment, muscle: t.primary_muscle_group };
  });
  return found;
}

/**
 * Bring the log up to date. The first time, it reads the last few weeks from Hevy, so
 * My lifts has targets the moment someone connects. Returns whether anything is new.
 */
export async function logWorkouts(userId: string, client: HevyClient, events: Array<{ type?: string; id?: string; workout?: Workout }> = []): Promise<boolean> {
  const cur = await getLifts(userId);
  if (cur && !events.length) return false;
  const news = cur ? events : (await client.recentWorkouts(WORKOUTS_KEPT)).map((workout) => ({ type: "updated", workout }));
  const found = await learn(client, cur?.info ?? {}, news.flatMap((e) => (e.workout ? [compact(e.workout)] : [])));
  let changed = false;
  await updateLifts(userId, (rec) => {
    Object.assign(rec.info, found);
    changed = merge(rec, news) > 0;
  });
  return changed || !cur;
}
