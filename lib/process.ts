import { randomId } from "./crypto";
import { HevyClient } from "./hevy";
import { applyEdits, BADGE, noteList, occurrenceOf, pairExercises, plainTitle, toPutBody, withBadge, type ExerciseEdit } from "./routine";
import { breakLength, breakPct, daysBetween } from "./rules/comeback";
import { ease, progress } from "./rules/engine";
import { loadText, usesStandardBar } from "./loading";
import { pool } from "./pool";
import { ourNotes, replyFor, standingNotes } from "./replies";
import { guessRule, rangeText } from "./rules/guess";
import { logWorkouts } from "./liftlog";
import { isStalled } from "./rules/stall";
import { autoSides, evenOutSides, resolveSide, SIDE_LABEL } from "./sides";
import { scaleWarmups } from "./warmups";
import { getChange, getKV, getLifts, getRules, getUser, getVersion, HISTORY_CAP, keys, listChanges, patchUser, saveChange, saveVersion, updateRules, type ChangeItem, type ChangeRecord, type ExerciseRule, type RoutineRules, type UserRecord } from "./store";
import type { RepGoal, RoutineSet, Routine, RuleConfig, Workout } from "./types";
import { fmt } from "./units";

export const exerciseKey = (index: number, templateId: string) => `${index}:${templateId}`;

// Sortable and strictly increasing within a server: two changes in the same
// millisecond still sort in the order they were made.
let lastMs = 0;
let seq = 0;
function newChangeId() {
  const now = Date.now();
  seq = now === lastMs ? seq + 1 : 0;
  lastMs = now;
  return `${new Date(now).toISOString().replace(/[:.]/g, "-")}_${String(seq).padStart(3, "0")}${randomId(4)}`;
}

/** Build rules for every exercise in a routine, keeping any the user already set. */
export async function buildRoutineRules(client: HevyClient, routine: Routine, existing: RoutineRules | undefined, units: "kg" | "lb", prefer?: RepGoal): Promise<RoutineRules> {
  const exercises: Record<string, ExerciseRule> = {};
  const used = new Set<string>();
  const kept = routine.exercises.map((ex, index) => {
    const k = exerciseKey(index, ex.exercise_template_id);
    // Same slot first; if the exercise moved, keep its rule and progress from its old slot.
    let prevKey: string | undefined = existing?.exercises[k] ? k : undefined;
    if (!prevKey && existing) prevKey = Object.keys(existing.exercises).find((key) => !used.has(key) && existing.exercises[key].templateId === ex.exercise_template_id && !routine.exercises.some((o, i) => i !== index && exerciseKey(i, o.exercise_template_id) === key));
    if (prevKey) used.add(prevKey);
    return prevKey ? existing!.exercises[prevKey] : undefined;
  });
  // Exercise details are only needed the first time. Read them together: one after another, a
  // lifter with ten routines waited half a minute for setup.
  const missing = [...new Set(routine.exercises.filter((_, i) => !kept[i]?.equipment).map((ex) => ex.exercise_template_id))];
  const templates = new Map(await pool(missing, 6, async (id) => [id, await client.getTemplate(id).catch(() => undefined)] as const));
  for (const [index, ex] of routine.exercises.entries()) {
    const k = exerciseKey(index, ex.exercise_template_id);
    const prev = kept[index];
    const template = templates.get(ex.exercise_template_id);
    // "none" also covers custom exercises without equipment, so they aren't looked up on every visit.
    const equipment = prev?.equipment ?? (template ? (template.equipment ?? "none") : undefined);
    exercises[k] = prev
      ? { ...prev, index, title: ex.title ?? prev.title, ...(equipment ? { equipment } : {}) }
      : { title: ex.title ?? template?.title ?? "Exercise", templateId: ex.exercise_template_id, index, rule: guessRule(ex, template, units, prefer), state: {}, ...(equipment ? { equipment } : {}) };
  }
  return { routineId: routine.id, title: plainTitle(routine.title), enabled: existing?.enabled ?? true, exercises, ...(existing?.warmupsFollow !== undefined ? { warmupsFollow: existing.warmupsFollow } : {}) };
}

/** Another run is on this workout right now, so it isn't finished yet. */
const BUSY = "in progress";

export type ProcessResult = { status: "duplicate" | "skipped" | "nochange" | "applied" | "pending"; changeId?: string; reason?: string };

/**
 * The whole job for one saved workout. Safe to call twice for the same
 * workout: the first call claims it and the second returns "duplicate".
 */
export async function processWorkout(userId: string, workoutId: string, client = new HevyClient(userId)): Promise<ProcessResult> {
  const kv = getKV();
  const claimKey = keys.processed(userId, workoutId);
  const claim = await claimWorkout(claimKey);
  if (claim === "done") return { status: "duplicate" };
  if (claim === "busy") return { status: "duplicate", reason: BUSY };
  const finish = async (r: ProcessResult) => {
    await kv.set(claimKey, { at: new Date().toISOString(), done: true });
    return r;
  };
  let saved = false;
  try {
    if (claim === "takeover") {
      // An earlier attempt died part-way. Finish what it started rather than calculating again.
      const prior = (await listChanges(userId, 60)).find((c) => c.workoutId === workoutId);
      if (prior) {
        if (prior.status === "applying") await resumeApplying(userId, prior.id, client);
        return finish({ status: "duplicate", changeId: prior.id, reason: "finished an interrupted run" });
      }
    }
    const user = await getUser(userId);
    if (!user) return finish({ status: "skipped", reason: "unknown user" });
    const workout = await client.getWorkout(workoutId);
    // Add it to My lifts straight away. The next sync does it if this doesn't.
    if (await getLifts(userId)) await logWorkouts(userId, client, [{ type: "updated", workout }]).catch((e) => console.error("lifts", userId, e));
    const routineId = workout.routine_id;
    if (!routineId) return finish({ status: "skipped", reason: "not started from a routine" });
    const rules = await getRules(userId);
    const managed = rules.routines[routineId];
    if (!managed?.enabled) return finish({ status: "skipped", reason: "routine not managed" });

    // Logged late or back-dated: a session from before one that already counted can't set the next weights.
    const trained = workoutTime(workout);
    const later = trained && (await listChanges(userId, 60)).find((c) => c.routineId === routineId && !c.kind && c.workoutId !== workoutId && c.status !== "error" && Date.parse(c.trainedAt ?? "") > trained);
    if (later) return finish({ status: "skipped", reason: "older than a workout already counted" });

    const routine = await client.getRoutine(routineId);
    const filled = await buildRoutineRules(client, routine, managed, user.units, user.repRange);

    const items = await computeItems(client, routine, workout, filled, user, true);

    const changedItems = items.filter((i) => i.changed);
    const edits = changedItems.map((i) => editFor(routine, i));
    // Every exercise you logged gets a note, changed or not, so you can see NextSet read the session
    // ("Below 8 reps. Holding 53 kg"). Holds, bodyweight sets and skipped exercises keep their old note.
    const noteEdits: ExerciseEdit[] = items
      .filter((i) => !i.changed && i.ruleKind !== "hold" && (i.done ?? []).some((d) => (d.weight_kg ?? 0) > 0))
      .map((i) => ({ ...editFor(routine, i), sets: i.before }));
    const change: ChangeRecord = {
      id: newChangeId(),
      userId,
      workoutId,
      workoutTitle: plainTitle(workout.title ?? routine.title),
      routineId,
      routineTitle: plainTitle(routine.title),
      createdAt: new Date().toISOString(),
      ...(trained ? { trainedAt: new Date(trained).toISOString() } : {}),
      status: "nochange",
      items,
      edits: [...edits, ...noteEdits],
    };
    const ask = edits.length > 0 && (user.askFirst || changedItems.some((i) => filled.exercises[exerciseKey(i.index, i.templateId)]?.rule.askFirst));
    if (edits.length === 0 || ask) {
      change.status = ask ? "pending" : "nochange";
      await saveChange(change);
      saved = true;
      await saveRuleState(userId, routineId, filled, routine.title, items);
      await dropWaitingComeback(userId, routineId);
      // Notes for the unchanged exercises go in now; weight changes wait for approval.
      await putNotesAndBadge(client, routine, noteEdits, ask ? BADGE.waiting : BADGE.on);
      return finish({ status: change.status, changeId: change.id });
    }
    // Record the intent first, so an interrupted run can be finished without counting this workout twice.
    change.status = "applying";
    await saveVersion(userId, change.id, routine);
    await saveChange(change);
    saved = true;
    await rememberFilled(userId, routineId, filled);
    await dropWaitingComeback(userId, routineId);
    await resumeApplying(userId, change.id, client, routine);
    return finish({ status: "applied", changeId: change.id });
  } catch (e) {
    // Nothing recorded yet: let Hevy's retry (or the next sync) start again.
    // Once a change is recorded, a later run finishes it (see claimWorkout).
    if (!saved) await kv.delete(claimKey);
    throw e;
  }
}

/** Which plates to load for each new barbell weight, unless they've turned it off. */
function addLoads(items: ChangeItem[], filled: RoutineRules, user: UserRecord) {
  if (user.plates === false) return;
  for (const it of items) {
    if (!it.changed || !usesStandardBar(filled.exercises[exerciseKey(it.index, it.templateId)]?.equipment, it.title)) continue;
    const top = Math.max(0, ...it.after.filter((s) => !s.type || s.type === "normal" || s.type === "failure").map((s) => s.weight_kg ?? 0));
    const load = top > 0 ? loadText(top, user.units, user.bar) : null;
    if (load) it.load = load;
  }
}

/** The write that puts one exercise's new sets and note into Hevy. */
function editFor(routine: Routine, i: ChangeItem): ExerciseEdit {
  const note = (i.side && !i.heldForSide ? `(${SIDE_LABEL[i.side].toLowerCase()}) ${i.reason}` : i.reason) + (i.load ? ` Load ${i.load}.` : "") + (i.stall ? " No new best in 3 sessions: type “deload” here to drop back and build up, or pick another way in NextSet." : "");
  return { index: i.index, exercise_template_id: i.templateId, sets: i.after, occurrence: occurrenceOf(routine.exercises, i.index), note };
}

/** They've trained this routine again, so lighter weights still waiting for a yes are out of date. */
async function dropWaitingComeback(userId: string, routineId: string) {
  for (const c of await listChanges(userId, 60)) {
    if (c.kind !== "comeback" || c.status !== "pending" || c.routineId !== routineId) continue;
    const full = await getChange(userId, c.id);
    if (full) await saveChange({ ...full, status: "rejected", error: "superseded" });
  }
}

/**
 * What one workout means for each exercise of its routine: the whole
 * calculation (rules, left/right pairs, warm-ups, the jump guard, stall flags),
 * with no writes. Used by processing and by the preview.
 */
async function computeItems(client: HevyClient, routine: Routine, workout: Workout, filled: RoutineRules, user: UserRecord, withStalls: boolean): Promise<ChangeItem[]> {
  const { units } = user;
  const items: ChangeItem[] = [];
  const auto = autoSides(routine.exercises);
  const stallChecks: Array<{ item: ChangeItem; templateId: string }> = [];
  for (const { index, routineEx, done } of pairExercises(routine, workout)) {
    const er = filled.exercises[exerciseKey(index, routineEx.exercise_template_id)];
    if (!er) continue;
    // Anything new they typed on this exercise in Hevy ("too heavy", "hurt") is an answer to NextSet.
    const standing = standingNotes(routineEx);
    const reply = er.rule.kind === "hold" ? null : replyFor(done, er.state.notesSeen ?? standing, workout, ourNotes(routineEx));
    const r = progress(routineEx, done, { ...er.rule, stackKg: er.stack, seenKg: er.seenKg }, er.state, units, reply);
    if (standing.length || er.state.notesSeen) r.state = { ...r.state, notesSeen: standing };
    const side = resolveSide(er, auto);
    const item: ChangeItem = { side, index, templateId: er.templateId, title: er.title, ruleKind: er.rule.kind, changed: r.changed, before: routineEx.sets, after: r.sets, reason: r.reason, prevState: er.state, nextState: r.state, ...(reply ? { reply } : {}), done: done.sets.filter((x) => !x.type || x.type === "normal" || x.type === "failure").filter((x) => x.reps != null).map((x) => ({ weight_kg: x.weight_kg ?? null, reps: x.reps ?? null, rpe: x.rpe ?? null })) };
    guardJump(item, units);
    const raised = item.changed && (item.after.find((s) => s.type !== "warmup")?.weight_kg ?? 0) > (routineEx.sets.find((s) => s.type !== "warmup")?.weight_kg ?? 0);
    const answered = er.stallSeenAt != null && Date.now() - Date.parse(er.stallSeenAt) < 14 * 864e5;
    if (er.rule.kind !== "hold" && !raised && !answered && withStalls && stallChecks.length < 4 && !stallChecks.some((x) => x.templateId === er.templateId)) stallChecks.push({ item, templateId: er.templateId });
    items.push(item);
  }
  // Stall checks are independent Hevy calls: run them together.
  await Promise.all(
    stallChecks.map(async ({ item, templateId }) => {
    try {
      const st = isStalled(await client.exerciseHistory(templateId));
      if (st.stalled && st.best) for (const it of items) if (it.templateId === templateId) it.stall = `No new best in 3 sessions (best estimated 1RM ${fmt(st.best, units)}).`;
    } catch {
      /* history is optional */
    }
    }),
  );
  evenOutSides(items, (it) => filled.exercises[exerciseKey(it.index, it.templateId)]?.keepEven !== false, units);
  // Warm-ups follow the final working weight (after any left/right hold).
  if (filled.warmupsFollow !== false) {
    for (const it of items) {
    if (!it.changed) continue;
    const step = filled.exercises[exerciseKey(it.index, it.templateId)]?.rule.roundStep ?? 2.5;
    it.after = scaleWarmups(it.before, it.after, step, units);
    }
  }
  addLoads(items, filled, user);

  return items;
}

/**
 * What NextSet would write into a routine right now, from its last workout,
 * without changing anything (the preview on the Rules page).
 */
export async function previewRoutine(userId: string, routineId: string, client = new HevyClient(userId)) {
  const user = await getUser(userId);
  const rules = await getRules(userId);
  const managed = rules.routines[routineId];
  if (!user || !managed) return null;
  const workout = await client.lastWorkoutFor(routineId);
  if (!workout) return { workout: null, items: [] as ChangeItem[], written: null };
  // Already handled: show what was really written. Running the rules on it again would count the session twice.
  const runs = (await listChanges(userId, 60)).filter((c) => c.workoutId === workout.id && c.routineId === routineId);
  const prior = runs[0];
  if (prior && (prior.status === "applied" || prior.status === "applying" || prior.status === "nochange" || prior.status === "pending")) {
    return { workout, items: prior.items, written: prior.status };
  }
  const routine = await client.getRoutine(routineId);
  const filled = await buildRoutineRules(client, routine, managed, user.units, user.repRange);
  // Undone: show what Redo would do, from the state before this workout was first counted.
  if (runs.length) rewindState(filled, runs[runs.length - 1]);
  return { workout, items: await computeItems(client, routine, workout, filled, user, false), written: null };
}

/** Put each exercise's rule state (miss counts, GZCLP stage) back to before a change was made. */
function rewindState(rr: RoutineRules, change: ChangeRecord) {
  for (const it of change.items) {
    const k = exerciseKey(it.index, it.templateId);
    if (rr.exercises[k]) rr.exercises[k] = { ...rr.exercises[k], state: it.prevState };
  }
}

/** A run this old without finishing has died. */
const STALE_MS = 180_000;

/** Claim a workout. A claim left behind by a run that died over 3 minutes ago can be taken over. */
async function claimWorkout(claimKey: string): Promise<"new" | "takeover" | "done" | "busy"> {
  const kv = getKV();
  const now = new Date().toISOString();
  if (await kv.set(claimKey, { at: now }, { onlyIfNew: true })) return "new";
  const cur = await kv.get<{ at: string; done?: boolean }>(claimKey);
  if (!cur) return (await kv.set(claimKey, { at: now }, { onlyIfNew: true })) ? "new" : "busy";
  if (cur.value.done) return "done";
  if (Date.now() - Date.parse(cur.value.at) < STALE_MS) return "busy";
  return (await kv.set(claimKey, { at: now }, { onlyIfMatch: cur.etag })) ? "takeover" : "busy";
}

/**
 * Write a recorded change to Hevy (unless Hevy already has it), then move the
 * rule state on and mark it applied. Safe to run again after an interruption.
 */
async function resumeApplying(userId: string, changeId: string, client: HevyClient, fresh?: Routine) {
  const c = await getChange(userId, changeId);
  if (!c || c.status !== "applying") return;
  const routine = fresh ?? (await client.getRoutine(c.routineId));
  const next = applyEdits(routine, c.edits);
  // A choice the lifter makes while a workout's changes still wait for approval keeps the 🟡.
  const waiting = c.kind && (await listChanges(userId, 60)).some((x) => x.status === "pending" && x.routineId === c.routineId);
  next.title = withBadge(next.title, waiting ? BADGE.waiting : BADGE.on);
  const already = JSON.stringify(toPutBody(next)) === JSON.stringify(toPutBody(routine));
  if (!already) await client.putRoutine(c.routineId, toPutBody(next));
  const rules = await getRules(userId);
  const rr = rules.routines[c.routineId];
  if (rr) await saveRuleState(userId, c.routineId, rr, routine.title, c.items, c.rules);
  await saveChange({ ...c, status: "applied" });
}

/** Keep rule entries for exercises seen for the first time in this run. */
async function rememberFilled(userId: string, routineId: string, filled: RoutineRules) {
  await updateRules(userId, (rec) => {
    const rr = (rec.routines[routineId] ??= filled);
    for (const [k, v] of Object.entries(filled.exercises)) rr.exercises[k] ??= v;
  });
}

/** Move each exercise's rule state (miss counts, GZCLP stage) on by this session. */
async function saveRuleState(userId: string, routineId: string, filled: RoutineRules, title: string, items: ChangeItem[], newRules: ChangeRecord["rules"] = {}) {
  await updateRules(userId, (rec) => {
    const rr = (rec.routines[routineId] ??= filled);
    rr.title = plainTitle(title);
    for (const [k, v] of Object.entries(filled.exercises)) rr.exercises[k] ??= v;
    for (const [k, r] of Object.entries(newRules)) if (rr.exercises[k]) rr.exercises[k].rule = r.after;
    for (const it of items) {
      const k = exerciseKey(it.index, it.templateId);
      const er = rr.exercises[k];
      if (!er) continue;
      er.state = it.nextState;
      er.equipment ??= filled.exercises[k]?.equipment;
      // Learn which weights this lifter can load on this exercise.
      const logged = (it.done ?? []).map((d) => d.weight_kg ?? 0).filter((w) => w > 0);
      if (logged.length) er.seenKg = [...new Set([...(er.seenKg ?? []), ...logged].map((w) => Math.round(w * 100) / 100))].sort((a, b) => a - b).slice(-80);
    }
  });
}

/**
 * Last line of defence: never write a jump that looks like a bug or a typo
 * (more than +25% and +10 kg, or below half), whatever the rule says.
 */
function guardJump(item: ChangeItem, units: "kg" | "lb") {
  if (!item.changed) return;
  const top = (sets: RoutineSet[]) => Math.max(0, ...sets.filter((s) => !s.type || s.type === "normal" || s.type === "failure").map((s) => s.weight_kg ?? 0));
  const before = top(item.before);
  const after = top(item.after);
  if (before <= 0 || !Number.isFinite(after)) return;
  const tooHigh = after > before * 1.25 && after - before > 10;
  const tooLow = after < before * 0.5;
  if (tooHigh || tooLow || after <= 0) {
    item.reason = `NextSet wanted to change ${fmt(before, units)} to ${fmt(after, units)}, which looks wrong, so it left this exercise alone. Check the increment on its Rules page. (${item.reason})`;
    item.after = item.before;
    item.changed = false;
    item.nextState = item.prevState;
  }
}

/** Write notes (no weight changes) and the badge in one update. Skips the write if nothing differs. Never fails the caller. */
async function putNotesAndBadge(client: HevyClient, routine: Routine, noteEdits: ExerciseEdit[], badge: string) {
  const next = applyEdits(routine, noteEdits);
  next.title = withBadge(next.title, badge);
  if (JSON.stringify(toPutBody(next)) === JSON.stringify(toPutBody(routine))) return;
  try {
    await client.putRoutine(routine.id, toPutBody(next));
  } catch (e) {
    console.error("notes", routine.id, e);
  }
}

/** Set the green/yellow badge on a routine's title. Skips the write if it's already right. Never fails the caller. */
async function putBadge(client: HevyClient, routine: Routine, badge: string | null) {
  const title = withBadge(routine.title, badge);
  if (title === routine.title) return;
  try {
    await client.putRoutine(routine.id, toPutBody({ ...routine, title }));
  } catch (e) {
    console.error("badge", routine.id, e);
  }
}

/** Show the 🟢 on routines as they're turned on, and take it off when they're turned off. */
export async function setRoutineStatus(userId: string, routineIds: { on: string[]; off: string[] }, client = new HevyClient(userId), justRead: Routine[] = []) {
  const jobs = [...routineIds.on.map((id) => [id, BADGE.on] as const), ...routineIds.off.map((id) => [id, null] as const)];
  await pool(jobs, 4, async ([id, badge]) => {
    try {
      const r = justRead.find((x) => x.id === id) ?? (await client.getRoutine(id));
      // Don't clear a 🟡 (changes waiting) by turning on again.
      if (badge && withBadge(r.title, null) !== r.title) return;
      await putBadge(client, r, badge);
    } catch (e) {
      console.error("setRoutineStatus", id, e);
    }
  });
}

/** A rep range chosen after these weights were worked out still stands when they're approved. */
function withNewerRange(e: ExerciseEdit, ranges: ChangeRecord[]): ExerciseEdit {
  const goal = ranges.flatMap((x) => x.items).find((i) => i.index === e.index && i.templateId === e.exercise_template_id)?.after.find(isWorking);
  return goal ? { ...e, sets: e.sets.map((s) => (isWorking(s) ? { ...s, reps: goal.reps, rep_range: goal.rep_range } : s)) } : e;
}

export async function approveChange(userId: string, changeId: string, client = new HevyClient(userId)) {
  const c = await getChange(userId, changeId);
  if (!c || c.status !== "pending") throw new Error("This change is not waiting for approval.");
  // Trained again since? Then a newer session has the say on those exercises, and approving this one
  // must not put its older weights back.
  const all = await listChanges(userId, 60);
  const since = all.slice(0, Math.max(0, all.findIndex((x) => x.id === c.id))).filter((x) => x.routineId === c.routineId && !["undone", "rejected", "error"].includes(x.status));
  const ranges = since.filter((x) => x.kind === "range");
  const newer = since.filter((x) => x.kind !== "range");
  const edits = c.edits.map((e) => withNewerRange(e, ranges)).filter((e) => !newer.some((x) => x.items.some((i) => i.index === e.index && i.templateId === e.exercise_template_id && (i.changed || (i.done ?? []).some((d) => (d.weight_kg ?? 0) > 0)))));
  if (!edits.length) {
    await saveChange({ ...c, status: "rejected", error: "superseded" });
    return;
  }
  const routine = await client.getRoutine(c.routineId);
  await saveVersion(userId, c.id, routine);
  const next = applyEdits(routine, edits);
  next.title = withBadge(next.title, all.some((x) => x.status === "pending" && x.id !== c.id && x.routineId === c.routineId) ? BADGE.waiting : BADGE.on);
  await client.putRoutine(c.routineId, toPutBody(next));
  // A workout's result counts whether or not its change is approved; lighter weights only count if they're used.
  if (c.kind) {
    const rr = (await getRules(userId)).routines[c.routineId];
    if (rr) await saveRuleState(userId, c.routineId, rr, routine.title, c.items);
  }
  await saveChange({ ...c, edits, status: "applied" });
}

export async function rejectChange(userId: string, changeId: string, client = new HevyClient(userId)) {
  const c = await getChange(userId, changeId);
  if (!c || c.status !== "pending") throw new Error("This change is not waiting for approval.");
  await saveChange({ ...c, status: "rejected" });
  const stillWaiting = (await listChanges(userId, 40)).some((x) => x.status === "pending" && x.routineId === c.routineId);
  if (!stillWaiting) await client.getRoutine(c.routineId).then((r) => putBadge(client, r, BADGE.on)).catch(() => {});
}

/** The newest applied change for a routine is the only one that can be undone. */
export async function canUndo(userId: string, c: ChangeRecord, recent?: ChangeRecord[]) {
  if (c.status !== "applied") return false;
  const list = recent ?? (await listChanges(userId, 50));
  const newest = list.find((x) => x.routineId === c.routineId && x.status === "applied");
  return newest?.id === c.id;
}

/**
 * Run an undone workout again with the rules as they are now (e.g. after
 * fixing a rep range). Only for the newest change to its routine, so it can't
 * replay an old session over newer progress.
 */
export async function redoChange(userId: string, changeId: string, client = new HevyClient(userId)) {
  const c = await getChange(userId, changeId);
  // Undone changes, and sessions that changed no weights (nothing to undo first).
  if (!c || c.kind || (c.status !== "undone" && c.status !== "nochange")) throw new Error("Only an undone change can be redone.");
  const recent = await listChanges(userId, 60);
  const newest = recent.find((x) => x.routineId === c.routineId);
  if (newest?.id !== c.id) throw new Error("Only the latest change to a routine can be redone.");
  // Make sure Hevy answers before taking anything apart, or a failure here would lose the session.
  await client.getWorkout(c.workoutId);
  // One session must only ever count once: put every exercise's rule state back to how it was
  // before this workout was first processed (earlier runs of the same workout included).
  const runs = recent.filter((x) => x.workoutId === c.workoutId && x.routineId === c.routineId);
  const first = runs[runs.length - 1] ?? c;
  await updateRules(userId, (rec) => {
    const rr = rec.routines[c.routineId];
    if (rr) rewindState(rr, first);
  });
  for (const r of runs) if (r.status === "undone" || r.status === "nochange") await saveChange({ ...((await getChange(userId, r.id)) ?? r), status: "rejected", error: "redone" });
  await getKV().delete(keys.processed(userId, c.workoutId));
  return processWorkout(userId, c.workoutId, client);
}

export async function undoChange(userId: string, changeId: string, client = new HevyClient(userId)) {
  const c = await getChange(userId, changeId);
  if (!c || !(await canUndo(userId, c))) throw new Error("Only the latest change to a routine can be undone.");
  const snapshot = await getVersion(userId, c.id);
  const current = await client.getRoutine(c.routineId);
  // Put back only what NextSet changed, so edits made in Hevy since then survive.
  const reverse: ExerciseEdit[] = c.edits.map((e) => {
    const was = snapshot?.exercises[e.index];
    const before = c.items.find((i) => i.index === e.index && i.templateId === e.exercise_template_id)?.before ?? was?.sets ?? e.sets;
    return { index: e.index, exercise_template_id: e.exercise_template_id, sets: before, note: null, exactNotes: was ? noteList(was) : [], occurrence: e.occurrence };
  });
  await client.putRoutine(c.routineId, toPutBody(applyEdits(current, reverse)));
  await updateRules(userId, (rec) => {
    const rr = rec.routines[c.routineId];
    if (!rr) return;
    for (const it of c.items) {
      const k = exerciseKey(it.index, it.templateId);
      if (rr.exercises[k]) rr.exercises[k].state = it.prevState;
    }
    if (c.ruleBefore && rr.exercises[c.ruleBefore.key]) rr.exercises[c.ruleBefore.key].rule = c.ruleBefore.rule;
    for (const [k, r] of Object.entries(c.rules ?? {})) if (rr.exercises[k]) rr.exercises[k].rule = r.before;
  });
  await saveChange({ ...c, status: "undone" });
}

/**
 * Re-read every routine NextSet knows about from Hevy, so exercises added,
 * removed, reordered or renamed there show up here. Rules and progress for
 * exercises that are still in the routine are kept.
 */
export async function refreshRoutines(userId: string, client = new HevyClient(userId), minAgeMs = 0, known?: UserRecord): Promise<{ updated: number; removed: number; changed?: boolean; otherRoutines?: Array<{ id: string; title: string }> }> {
  const user = known ?? (await getUser(userId));
  if (!user || user.disconnected) return { updated: 0, removed: 0 };
  if (minAgeMs && user.routinesRefreshedAt && Date.now() - Date.parse(user.routinesRefreshedAt) < minAgeMs) return { updated: 0, removed: 0, otherRoutines: user.otherRoutines };
  const current = await getRules(userId);
  const ids = Object.keys(current.routines);
  const all = await client.listRoutines();
  const live = new Map(all.map((r) => [r.id, r]));
  const otherRoutines = all.filter((r) => !current.routines[r.id]).map((r) => ({ id: r.id, title: plainTitle(r.title) }));
  const built: RoutineRules[] = [];
  const gone = new Set<string>();
  for (const id of ids) {
    let r = live.get(id);
    if (!r) {
      // Missing from the list: only forget it if Hevy confirms it's deleted.
      try {
        r = await client.getRoutine(id);
      } catch (e) {
        if ((e as { status?: number }).status === 404) gone.add(id);
        continue;
      }
    }
    if (r) {
      built.push(await buildRoutineRules(client, r, current.routines[id], user.units, user.repRange));
      // First time we see a managed routine without its 🟢, add it.
      if (current.routines[id].enabled && withBadge(r.title, null) === r.title) await setRoutineStatus(userId, { on: [id], off: [] }, client);
    }
  }
  let removed = 0;
  const was = JSON.stringify(current);
  const saved = await updateRules(userId, (rec) => {
    removed = 0;
    for (const id of Object.keys(rec.routines)) {
      if (gone.has(id)) {
        delete rec.routines[id];
        removed++;
      }
    }
    for (const b of built) {
      const latest = rec.routines[b.routineId];
      // Keep anything a workout, a saved form or an answer wrote while we were reading Hevy.
      for (const [k, e] of Object.entries(b.exercises)) {
        const l = latest && Object.values(latest.exercises).find((x) => x.templateId === e.templateId && x.index === e.index);
        if (l) b.exercises[k] = { ...e, ...l, title: e.title, ...(l.equipment ?? e.equipment ? { equipment: l.equipment ?? e.equipment } : {}) };
      }
      rec.routines[b.routineId] = { ...b, enabled: latest?.enabled ?? b.enabled, ...(latest?.warmupsFollow !== undefined ? { warmupsFollow: latest.warmupsFollow } : {}) };
    }
  });
  await patchUser(userId, { routinesRefreshedAt: new Date().toISOString(), otherRoutines });
  const changed = JSON.stringify(saved) !== was || JSON.stringify(otherRoutines) !== JSON.stringify(user.otherRoutines ?? []);
  return { updated: built.length, removed, changed, otherRoutines };
}

/** Look a little further back than the last check: a workout can reach Hevy's feed a moment late. */
const OVERLAP_MS = 5 * 60_000;
/** A workout that still can't be read after this long is left alone. */
const GIVE_UP_MS = 7 * 864e5;

/**
 * Catch up on workouts the webhook missed. Only workouts created after the
 * user connected are processed. The place we've checked up to only moves on
 * once every workout before it is dealt with, so a Hevy hiccup can't lose one.
 */
export async function syncUser(userId: string, client = new HevyClient(userId)): Promise<{ processed: number; changed: boolean }> {
  const user = await getUser(userId);
  if (!user || user.disconnected) return { processed: 0, changed: false };
  const repaired = await finishInterrupted(userId, client).catch((e) => (console.error("repair", userId, e), 0));
  const since = user.lastSyncAt ? new Date(Math.max(Date.parse(user.connectedAt), Date.parse(user.lastSyncAt) - OVERLAP_MS)).toISOString() : user.connectedAt;
  const startedAt = new Date().toISOString();
  const events = await client.workoutEventsSince(since);
  // My lifts counts every workout, from a routine or not. If that fails, look at the same stretch again next time.
  const logged = await logWorkouts(userId, client, events).catch((e) => (console.error("lifts", userId, e), null));
  const fresh = events
    .map((e) => e.workout)
    .filter((w): w is NonNullable<typeof w> => !!w && !!w.id && !!w.routine_id)
    .filter((w) => ((w as { created_at?: string }).created_at ?? w.start_time ?? "") >= user.connectedAt)
    .sort((a, b) => workoutTime(a) - workoutTime(b)); // in the order they were trained
  let processed = 0;
  // A routine whose workout couldn't be handled yet: its later workouts wait, so they count in order.
  const waiting = new Set<string>();
  for (const w of fresh) {
    if (waiting.has(w.routine_id!)) continue;
    try {
      const r = await processWorkout(userId, w.id, client);
      if (r.reason === BUSY) waiting.add(w.routine_id!);
      else if (r.status !== "duplicate") processed++;
    } catch (e) {
      console.error("sync: workout", w.id, e);
      if ((e as { status?: number }).status !== 404 && Date.now() - workoutTime(w) < GIVE_UP_MS) waiting.add(w.routine_id!);
    }
  }
  // The newest workout of any kind, so a break is measured from real training, not just managed routines.
  const ended = Math.max(0, ...events.map((e) => workoutTime(e.workout)));
  const known = Date.parse(user.lastWorkoutAt ?? "") || 0;
  await patchUser(userId, { ...(waiting.size || logged === null ? {} : { lastSyncAt: startedAt }), ...(ended > known ? { lastWorkoutAt: new Date(ended).toISOString() } : {}) });
  const eased = await easeBackIn(userId, client).catch((e) => (console.error("comeback", userId, e), { eased: 0 }));
  return { processed, changed: processed + repaired + eased.eased > 0 || logged === true };
}

/** Finish writes that were cut off part-way (a timeout, a restart), so nothing sits at "Updating Hevy" for good. */
async function finishInterrupted(userId: string, client: HevyClient): Promise<number> {
  const list = await listChanges(userId, 60);
  let n = 0;
  for (const c of list) {
    if (c.status !== "applying" || Date.now() - Date.parse(c.createdAt) < STALE_MS) continue;
    if (list.find((x) => x.routineId === c.routineId)?.id === c.id) await resumeApplying(userId, c.id, client);
    else {
      // Something newer has happened to this routine since: too late to write it.
      const full = await getChange(userId, c.id);
      if (full) await saveChange({ ...full, status: "error", error: "interrupted" });
    }
    n++;
  }
  return n;
}

/** When a workout finished, in ms (0 if Hevy didn't say). */
function workoutTime(w: Workout | undefined | null): number {
  return Date.parse(w?.end_time ?? w?.start_time ?? w?.created_at ?? "") || 0;
}

/**
 * Comeback mode. Two weeks or more without a workout in Hevy: lower the
 * weights in each managed routine before the first session back, and remember
 * the old weight so progression can climb back to it in bigger steps. Goes a
 * step lighter if the break gets longer. Each step happens once, can be undone
 * (which also stops further steps), and waits for approval under "ask me first".
 */
export async function easeBackIn(userId: string, client = new HevyClient(userId), now = Date.now()): Promise<{ eased: number }> {
  const user = await getUser(userId);
  if (!user || user.disconnected || user.comeback === false) return { eased: 0 };
  const known = Date.parse(user.lastWorkoutAt ?? "") || 0;
  if (known && !breakPct(daysBetween(known, now))) return { eased: 0 };
  const history = await listChanges(userId, HISTORY_CAP);
  // What this break has been checked against. A session processed late (an old workout Hevy sends
  // after the fact) changes it, so the routine it belongs to still gets looked at.
  const latest = history.find((c) => !c.kind)?.id ?? "none";
  const markFor = (last: number, pct: number | null) => `${last}|${pct}|${latest}`;
  if (known && user.easedFor === markFor(known, breakPct(daysBetween(known, now)))) return { eased: 0 };
  // Looks like a break (or we don't know yet): check with Hevy before touching anything.
  const last = workoutTime(await client.latestWorkout());
  if (!last) return { eased: 0 };
  if (last !== known) await patchUser(userId, { lastWorkoutAt: new Date(last).toISOString() });
  const days = daysBetween(last, now);
  const pct = breakPct(days);
  const mark = markFor(last, pct);
  if (!pct || user.easedFor === mark) return { eased: 0 };

  const rules = await getRules(userId);
  let eased = 0;
  let failed = false;
  for (const managed of Object.values(rules.routines)) {
    if (!managed.enabled) continue;
    try {
      if (await easeRoutine(user, managed, history.filter((c) => c.routineId === managed.routineId), { last, days, pct }, client)) eased++;
    } catch (e) {
      failed = true; // the next sync tries this routine again
      console.error("comeback", managed.routineId, e);
    }
  }
  if (!failed) await patchUser(userId, { easedFor: mark });
  return { eased };
}

async function easeRoutine(user: UserRecord, managed: RoutineRules, history: ChangeRecord[], gap: { last: number; days: number; pct: number }, client: HevyClient): Promise<boolean> {
  const { userId } = user;
  const routineId = managed.routineId;
  // Only routines NextSet has seen trained: a new user's weights are left as they set them.
  if (!history.some((c) => !c.kind)) return false;
  const thisBreak = history.filter((c) => c.kind === "comeback" && c.breakFrom === gap.last);
  if (thisBreak.some((c) => c.status === "undone" || (c.status === "rejected" && c.error !== "superseded"))) return false; // they said no
  const done = thisBreak.find((c) => c.status === "applied");
  if (done && (done.breakPct ?? 0) >= gap.pct) return false;

  const kv = getKV();
  const workoutId = `break_${routineId}_${gap.last}_${Math.round(gap.pct * 100)}`;
  const claimKey = keys.processed(userId, workoutId);
  const claim = await claimWorkout(claimKey);
  if (claim === "done") return false;
  if (claim === "busy") throw new Error("another run is easing this routine"); // look again next time
  const finish = () => kv.set(claimKey, { at: new Date().toISOString(), done: true });
  if (claim === "takeover") {
    const prior = history.find((c) => c.workoutId === workoutId);
    if (prior) {
      if (prior.status === "applying") await resumeApplying(userId, prior.id, client);
      await finish();
      return prior.status === "applying";
    }
  }
  let saved = false;
  try {
    const routine = await client.getRoutine(routineId);
    const filled = await buildRoutineRules(client, routine, managed, user.units, user.repRange);
    // A longer break goes from the weight already eased, not from the top again.
    const factor = (1 - gap.pct) / (1 - (done?.breakPct ?? 0));
    const why = `${breakLength(gap.days)} since your last workout.`;
    const auto = autoSides(routine.exercises);
    const items: ChangeItem[] = [];
    for (const [index, ex] of routine.exercises.entries()) {
      const er = filled.exercises[exerciseKey(index, ex.exercise_template_id)];
      if (!er) continue;
      const r = ease(ex, { ...er.rule, stackKg: er.stack, seenKg: er.seenKg }, er.state, user.units, factor, why);
      if (!r.changed) continue;
      const after = filled.warmupsFollow !== false ? scaleWarmups(ex.sets, r.sets, er.rule.roundStep, user.units) : r.sets;
      const item: ChangeItem = { side: resolveSide(er, auto), index, templateId: er.templateId, title: er.title, ruleKind: er.rule.kind, changed: true, before: ex.sets, after, reason: r.reason, prevState: er.state, nextState: r.state };
      guardJump(item, user.units);
      if (item.changed) items.push(item);
    }
    addLoads(items, filled, user);
    if (!items.length) {
      await finish();
      return false;
    }
    const ask = user.askFirst || items.some((i) => filled.exercises[exerciseKey(i.index, i.templateId)]?.rule.askFirst);
    const change: ChangeRecord = {
      id: newChangeId(),
      userId,
      workoutId,
      workoutTitle: `Easing you back in after ${breakLength(gap.days)}`,
      routineId,
      routineTitle: plainTitle(routine.title),
      createdAt: new Date().toISOString(),
      status: ask ? "pending" : "applying",
      kind: "comeback",
      breakFrom: gap.last,
      breakPct: gap.pct,
      items,
      edits: items.map((i) => editFor(routine, i)),
    };
    await dropWaitingComeback(userId, routineId); // an earlier, smaller step nobody answered
    if (!ask) await saveVersion(userId, change.id, routine);
    await saveChange(change);
    saved = true;
    await rememberFilled(userId, routineId, filled);
    if (ask) await putBadge(client, routine, BADGE.waiting);
    else await resumeApplying(userId, change.id, client, routine);
    await finish();
    return true;
  } catch (e) {
    if (!saved) await kv.delete(claimKey);
    throw e;
  }
}

export type StuckChoice = "drop" | "range" | "keep";

/**
 * The lifter's answer when a lift has stopped improving: drop back and build
 * up again, work in a wider rep range, or keep going. The first two are
 * written into Hevy straight away and can be undone like any other change.
 */
export async function answerStuck(userId: string, routineId: string, key: string, choice: StuckChoice, client = new HevyClient(userId)): Promise<void> {
  const user = await getUser(userId);
  const managed = (await getRules(userId)).routines[routineId];
  const latest = (await listChanges(userId, HISTORY_CAP)).find((c) => c.routineId === routineId && !c.kind);
  if (!user || !managed || !managed.exercises[key]) throw new Error("not found");
  const seen = () =>
    updateRules(userId, (rec) => {
      const er = rec.routines[routineId]?.exercises[key];
      if (!er) return;
      er.stallSeen = latest?.id ?? "none";
      er.stallSeenAt = new Date().toISOString();
    });
  if (choice === "keep") return void (await seen());

  const routine = await client.getRoutine(routineId);
  const filled = await buildRoutineRules(client, routine, managed, user.units, user.repRange);
  const er = filled.exercises[key];
  const ex = er && routine.exercises[er.index];
  if (!er || !ex) throw new Error("not found");
  let after: RoutineSet[];
  let reason: string;
  let nextState = er.state;
  if (choice === "drop") {
    const r = ease(ex, { ...er.rule, stackKg: er.stack, seenKg: er.seenKg }, er.state, user.units, 0.9, "You chose to drop back and build up.");
    if (!r.changed) throw new Error("too light to drop");
    after = filled.warmupsFollow !== false ? scaleWarmups(ex.sets, r.sets, er.rule.roundStep, user.units) : r.sets;
    reason = r.reason;
    nextState = r.state;
  } else {
    if (er.rule.kind !== "double") throw new Error("range is for double progression");
    const now = ex.sets.find((s) => s.rep_range)?.rep_range;
    const min = er.rule.repMin ?? now?.start ?? 8;
    const max = Math.min(30, (er.rule.repMax ?? now?.end ?? 12) + 3);
    after = ex.sets.map((s) => (!s.type || s.type === "normal" || s.type === "failure" ? { ...s, reps: null, rep_range: { start: min, end: max } } : { ...s }));
    reason = `You chose a wider range: ${min}-${max} reps at the same weight. It goes up once every set reaches ${max}.`;
    nextState = { ...er.state, fails: 0 };
    await updateRules(userId, (rec) => {
      const live = rec.routines[routineId]?.exercises[key];
      if (live) live.rule = { ...live.rule, repMin: min, repMax: max };
    });
  }
  const item: ChangeItem = { side: resolveSide(er, autoSides(routine.exercises)), index: er.index, templateId: er.templateId, title: er.title, ruleKind: er.rule.kind, changed: true, before: ex.sets, after, reason, prevState: er.state, nextState };
  addLoads([item], filled, user);
  const change: ChangeRecord = {
    id: newChangeId(),
    userId,
    workoutId: `reset_${routineId}_${Date.now()}`,
    workoutTitle: `${er.title}: ${choice === "drop" ? "dropped back to build up" : "wider rep range"}`,
    routineId,
    routineTitle: plainTitle(routine.title),
    createdAt: new Date().toISOString(),
    status: "applying",
    kind: "reset",
    ...(choice === "range" ? { ruleBefore: { key, rule: managed.exercises[key].rule } } : {}),
    items: [item],
    edits: [editFor(routine, item)],
  };
  await saveVersion(userId, change.id, routine);
  await saveChange(change);
  try {
    // Second go reads the routine again, so a write that did land (but timed out) isn't done twice.
    await resumeApplying(userId, change.id, client, routine).catch(() => resumeApplying(userId, change.id, client));
  } catch (e) {
    await saveChange({ ...change, status: "error", error: "not written" });
    if (choice === "range") {
      await updateRules(userId, (rec) => {
        const live = rec.routines[routineId]?.exercises[key];
        if (live) live.rule = managed.exercises[key].rule;
      });
    }
    throw e;
  }
  await seen();
}

const isWorking = (s: RoutineSet) => !s.type || s.type === "normal" || s.type === "failure";

/** The rep range to put on an exercise, or nothing to leave it alone. */
type PickRange = (key: string, er: ExerciseRule) => RepGoal | undefined;

/**
 * What putting a rep range on a routine means: double progression in that range, and the range on each
 * working set. Weights, warm-ups, drop sets, bodyweight and timed exercises stay as they are.
 * `was` holds the rules from before, when the new ones are already saved (the Rules page).
 */
function planRange(routine: Routine, filled: RoutineRules, pick: PickRange, was: Record<string, RuleConfig> = {}): { items: ChangeItem[]; rules: NonNullable<ChangeRecord["rules"]> } {
  const auto = autoSides(routine.exercises);
  const items: ChangeItem[] = [];
  const rules: NonNullable<ChangeRecord["rules"]> = {};
  for (const [index, ex] of routine.exercises.entries()) {
    const key = exerciseKey(index, ex.exercise_template_id);
    const er = filled.exercises[key];
    const range = er && pick(key, er);
    if (!range || !ex.sets.some(isWorking)) continue;
    const top = Math.max(0, ...ex.sets.map((s) => s.weight_kg ?? 0));
    if (top === 0 && (!er.equipment || er.equipment === "none")) continue; // bodyweight
    const before = was[key] ?? er.rule;
    const after: RuleConfig = { ...er.rule, kind: "double", repMin: range.min, repMax: range.max, targetReps: undefined };
    if (before.kind !== "double" || before.repMin !== range.min || before.repMax !== range.max) rules[key] = { before, after };
    const fits = (s: RoutineSet) => !isWorking(s) || (s.rep_range?.start === range.min && s.rep_range?.end === range.max);
    if (ex.sets.every(fits)) continue;
    const sets = ex.sets.map((s) => (fits(s) ? { ...s } : { ...s, reps: range.min, rep_range: { start: range.min, end: range.max } }));
    const heavy = top > 0 && range.min > (before.repMax ?? before.targetReps ?? 99) ? ` If ${range.min} is too many, type “too heavy” here.` : "";
    const reason = `You chose ${rangeText(range)} reps. ${top > 0 ? "Same weight as before; it" : "The weight"} goes up once every set reaches ${range.max}.${heavy}`;
    const nextState = before.kind === "double" ? { ...er.state, fails: 0 } : {};
    items.push({ side: resolveSide(er, auto), index, templateId: er.templateId, title: er.title, ruleKind: "double", changed: true, before: ex.sets, after: sets, reason, prevState: er.state, nextState });
  }
  return { items, rules };
}

/** One range for every weighted lift, except ones on a program with its own reps (GZCLP, RPE, top set, hold). */
export const sameRange = (range: RepGoal): PickRange => (_key, er) => (er.rule.kind === "double" || er.rule.kind === "linear" ? range : undefined);

/**
 * Put the rep range the lifter just chose on these routines, in NextSet and in Hevy, as one change per
 * routine that Undo can take back. It's their own choice, so it doesn't wait for "Ask me first".
 * A routine Hevy wouldn't take keeps its old range in both places.
 */
export async function applyRange(userId: string, pick: PickRange, routineIds: string[], client = new HevyClient(userId), opts: { justRead?: Routine[]; was?: Record<string, RuleConfig> } = {}): Promise<{ written: string[]; failed: string[]; lifts: number }> {
  const out = { written: [] as string[], failed: [] as string[], lifts: 0 };
  const user = await getUser(userId);
  const all = await getRules(userId);
  if (!user) return out;
  await pool(routineIds, 4, async (id) => {
    const managed = all.routines[id];
    if (!managed) return;
    try {
      const routine = opts.justRead?.find((r) => r.id === id) ?? (await client.getRoutine(id));
      const filled = await buildRoutineRules(client, routine, managed, user.units, user.repRange);
      const { items, rules } = planRange(routine, filled, pick, opts.was);
      const lifts = new Set([...Object.keys(rules), ...items.map((i) => exerciseKey(i.index, i.templateId))]).size;
      if (!items.length) {
        // Hevy already shows this range: only the rules need to know.
        if (lifts) await saveRuleState(userId, id, filled, routine.title, [], rules);
        out.lifts += lifts;
        return;
      }
      const chosen = [...new Set(items.map((i) => /^You chose (\S+) reps/.exec(i.reason)![1]))];
      const change: ChangeRecord = {
        id: newChangeId(),
        userId,
        workoutId: `range_${id}_${Date.now()}`,
        workoutTitle: `${plainTitle(routine.title)}: ${chosen.length === 1 ? `${chosen[0]} reps` : "new rep ranges"} on ${items.length === 1 ? items[0].title : `${items.length} lifts`}`,
        routineId: id,
        routineTitle: plainTitle(routine.title),
        createdAt: new Date().toISOString(),
        status: "applying",
        kind: "range",
        rules,
        items,
        edits: items.map((i) => editFor(routine, i)),
      };
      await saveVersion(userId, change.id, routine);
      await saveChange(change);
      try {
        // Second go reads the routine again, so a write that did land (but timed out) isn't done twice.
        await resumeApplying(userId, change.id, client, routine).catch(() => resumeApplying(userId, change.id, client));
      } catch (e) {
        await saveChange({ ...change, status: "error", error: "not written" });
        throw e;
      }
      out.written.push(id);
      out.lifts += lifts;
    } catch (e) {
      console.error("rep range", id, e);
      out.failed.push(id);
    }
  });
  return out;
}
