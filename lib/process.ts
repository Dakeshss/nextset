import { randomId } from "./crypto";
import { HevyClient } from "./hevy";
import { applyEdits, BADGE, noteList, occurrenceOf, pairExercises, plainTitle, toPutBody, withBadge, type ExerciseEdit } from "./routine";
import { progress } from "./rules/engine";
import { guessRule } from "./rules/guess";
import { isStalled } from "./rules/stall";
import { autoSides, evenOutSides, resolveSide, SIDE_LABEL } from "./sides";
import { getChange, getKV, getRules, getUser, getVersion, keys, listChanges, patchUser, saveChange, saveVersion, updateRules, type ChangeItem, type ChangeRecord, type ExerciseRule, type RoutineRules } from "./store";
import type { Routine } from "./types";
import { fmt } from "./units";

export const exerciseKey = (index: number, templateId: string) => `${index}:${templateId}`;

function newChangeId() {
  return `${new Date().toISOString().replace(/[:.]/g, "-")}_${randomId(4)}`;
}

/** Build rules for every exercise in a routine, keeping any the user already set. */
export async function buildRoutineRules(client: HevyClient, routine: Routine, existing: RoutineRules | undefined, units: "kg" | "lb"): Promise<RoutineRules> {
  const exercises: Record<string, ExerciseRule> = {};
  const used = new Set<string>();
  for (const [index, ex] of routine.exercises.entries()) {
    const k = exerciseKey(index, ex.exercise_template_id);
    // Same slot first; if the exercise moved, keep its rule and progress from its old slot.
    let prevKey: string | undefined = existing?.exercises[k] ? k : undefined;
    if (!prevKey && existing) prevKey = Object.keys(existing.exercises).find((key) => !used.has(key) && existing.exercises[key].templateId === ex.exercise_template_id && !routine.exercises.some((o, i) => i !== index && exerciseKey(i, o.exercise_template_id) === key));
    const prev = prevKey ? existing!.exercises[prevKey] : undefined;
    if (prev && prevKey) {
      used.add(prevKey);
      exercises[k] = { ...prev, index, title: ex.title ?? prev.title };
      continue;
    }
    const template = await client.getTemplate(ex.exercise_template_id);
    exercises[k] = { title: ex.title ?? template?.title ?? "Exercise", templateId: ex.exercise_template_id, index, rule: guessRule(ex, template, units), state: {} };
  }
  return { routineId: routine.id, title: plainTitle(routine.title), enabled: existing?.enabled ?? true, exercises };
}

export type ProcessResult = { status: "duplicate" | "skipped" | "nochange" | "applied" | "pending"; changeId?: string; reason?: string };

/**
 * The whole job for one saved workout. Safe to call twice for the same
 * workout: the first call claims it and the second returns "duplicate".
 */
export async function processWorkout(userId: string, workoutId: string, client = new HevyClient(userId)): Promise<ProcessResult> {
  const kv = getKV();
  const claimKey = keys.processed(userId, workoutId);
  if (!(await kv.set(claimKey, { at: new Date().toISOString() }, { onlyIfNew: true }))) return { status: "duplicate" };
  try {
    const user = await getUser(userId);
    if (!user) return { status: "skipped", reason: "unknown user" };
    const workout = await client.getWorkout(workoutId);
    const routineId = workout.routine_id;
    if (!routineId) return { status: "skipped", reason: "not started from a routine" };
    const rules = await getRules(userId);
    const managed = rules.routines[routineId];
    if (!managed?.enabled) return { status: "skipped", reason: "routine not managed" };

    const routine = await client.getRoutine(routineId);
    const filled = await buildRoutineRules(client, routine, managed, user.units);

    const items: ChangeItem[] = [];
    const auto = autoSides(routine.exercises);
    let historyCalls = 0;
    for (const { index, routineEx, done } of pairExercises(routine, workout)) {
      const er = filled.exercises[exerciseKey(index, routineEx.exercise_template_id)];
      if (!er) continue;
      const r = progress(routineEx, done, er.rule, er.state, user.units);
      const side = resolveSide(er, auto);
      const item: ChangeItem = { side, index, templateId: er.templateId, title: er.title, ruleKind: er.rule.kind, changed: r.changed, before: routineEx.sets, after: r.sets, reason: r.reason, prevState: er.state, nextState: r.state, done: done.sets.filter((x) => !x.type || x.type === "normal" || x.type === "failure").filter((x) => x.reps != null).map((x) => ({ weight_kg: x.weight_kg ?? null, reps: x.reps ?? null, rpe: x.rpe ?? null })) };
      const raised = r.changed && (r.sets.find((s) => s.type !== "warmup")?.weight_kg ?? 0) > (routineEx.sets.find((s) => s.type !== "warmup")?.weight_kg ?? 0);
      if (er.rule.kind !== "hold" && !raised && historyCalls < 4) {
        historyCalls++;
        try {
          const st = isStalled(await client.exerciseHistory(er.templateId));
          if (st.stalled && st.best) item.stall = `No new best in 3 sessions (best estimated 1RM ${fmt(st.best, user.units)}). Consider a deload week or swapping the variation.`;
        } catch {
          /* history is optional */
        }
      }
      items.push(item);
    }
    evenOutSides(items, (it) => filled.exercises[exerciseKey(it.index, it.templateId)]?.keepEven !== false, user.units);

    // Rule state moves with the session, whether or not the edit is approved.
    await updateRules(userId, (rec) => {
      const rr = (rec.routines[routineId] ??= filled);
      rr.title = plainTitle(routine.title);
      for (const [k, v] of Object.entries(filled.exercises)) rr.exercises[k] ??= v;
      for (const it of items) {
        const k = exerciseKey(it.index, it.templateId);
        if (rr.exercises[k]) rr.exercises[k].state = it.nextState;
      }
    });

    const changedItems = items.filter((i) => i.changed);
    const edits: ExerciseEdit[] = changedItems.map((i) => ({ index: i.index, exercise_template_id: i.templateId, sets: i.after, occurrence: occurrenceOf(routine.exercises, i.index), note: i.side && !i.heldForSide ? `(${SIDE_LABEL[i.side].toLowerCase()}) ${i.reason}` : i.reason }));
    const change: ChangeRecord = {
      id: newChangeId(),
      userId,
      workoutId,
      workoutTitle: plainTitle(workout.title ?? routine.title),
      routineId,
      routineTitle: plainTitle(routine.title),
      createdAt: new Date().toISOString(),
      status: "nochange",
      items,
      edits,
    };
    if (edits.length === 0) {
      await saveChange(change);
      await putBadge(client, routine, BADGE.on);
      return { status: "nochange", changeId: change.id };
    }
    const ask = user.askFirst || changedItems.some((i) => filled.exercises[exerciseKey(i.index, i.templateId)]?.rule.askFirst);
    if (ask) {
      change.status = "pending";
      await saveChange(change);
      await putBadge(client, routine, BADGE.waiting);
      return { status: "pending", changeId: change.id };
    }
    await saveVersion(userId, change.id, routine);
    const next = applyEdits(routine, edits);
    next.title = withBadge(next.title, BADGE.on);
    await client.putRoutine(routineId, toPutBody(next));
    change.status = "applied";
    await saveChange(change);
    return { status: "applied", changeId: change.id };
  } catch (e) {
    // Let Hevy's retry (or the next sync) try again.
    await kv.delete(claimKey);
    throw e;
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
export async function setRoutineStatus(userId: string, routineIds: { on: string[]; off: string[] }, client = new HevyClient(userId)) {
  for (const [ids, badge] of [[routineIds.on, BADGE.on], [routineIds.off, null]] as const) {
    for (const id of ids) {
      try {
        const r = await client.getRoutine(id);
        // Don't clear a 🟡 (changes waiting) by turning on again.
        if (badge && withBadge(r.title, null) !== r.title) continue;
        await putBadge(client, r, badge);
      } catch (e) {
        console.error("setRoutineStatus", id, e);
      }
    }
  }
}

export async function approveChange(userId: string, changeId: string, client = new HevyClient(userId)) {
  const c = await getChange(userId, changeId);
  if (!c || c.status !== "pending") throw new Error("This change is not waiting for approval.");
  const routine = await client.getRoutine(c.routineId);
  await saveVersion(userId, c.id, routine);
  const next = applyEdits(routine, c.edits);
  next.title = withBadge(next.title, BADGE.on);
  await client.putRoutine(c.routineId, toPutBody(next));
  await saveChange({ ...c, status: "applied" });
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
  });
  await saveChange({ ...c, status: "undone" });
}

/**
 * Catch up on workouts the webhook missed (e.g. if our site was down).
 * Only workouts created after the user connected are processed.
 */
/**
 * Re-read every routine NextSet knows about from Hevy, so exercises added,
 * removed, reordered or renamed there show up here. Rules and progress for
 * exercises that are still in the routine are kept.
 */
export async function refreshRoutines(userId: string, client = new HevyClient(userId), minAgeMs = 0) {
  const user = await getUser(userId);
  if (!user || user.disconnected) return { updated: 0, removed: 0 };
  if (minAgeMs && user.routinesRefreshedAt && Date.now() - Date.parse(user.routinesRefreshedAt) < minAgeMs) return { updated: 0, removed: 0 };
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
      built.push(await buildRoutineRules(client, r, current.routines[id], user.units));
      // First time we see a managed routine without its 🟢, add it.
      if (current.routines[id].enabled && withBadge(r.title, null) === r.title) await putBadge(client, r, BADGE.on);
    }
  }
  let removed = 0;
  await updateRules(userId, (rec) => {
    for (const id of Object.keys(rec.routines)) {
      if (gone.has(id)) {
        delete rec.routines[id];
        removed++;
      }
    }
    for (const b of built) {
      const latest = rec.routines[b.routineId];
      // Keep any state a workout wrote while we were reading Hevy.
      for (const [k, e] of Object.entries(b.exercises)) {
        const l = latest && Object.values(latest.exercises).find((x) => x.templateId === e.templateId && x.index === e.index);
        if (l) b.exercises[k] = { ...e, rule: l.rule, state: l.state };
      }
      rec.routines[b.routineId] = { ...b, enabled: latest?.enabled ?? b.enabled };
    }
  });
  await patchUser(userId, { routinesRefreshedAt: new Date().toISOString(), otherRoutines });
  return { updated: built.length, removed };
}

export async function syncUser(userId: string, client = new HevyClient(userId)) {
  const user = await getUser(userId);
  if (!user || user.disconnected) return { processed: 0 };
  await refreshRoutines(userId, client).catch((e) => console.error("refreshRoutines", e));
  const since = user.lastSyncAt ?? user.connectedAt;
  const startedAt = new Date().toISOString();
  const events = await client.workoutEventsSince(since);
  const fresh = events
    .map((e) => e.workout)
    .filter((w): w is NonNullable<typeof w> => !!w && !!w.id && !!w.routine_id)
    .filter((w) => ((w as { created_at?: string }).created_at ?? w.start_time ?? "") >= user.connectedAt)
    .reverse();
  let processed = 0;
  for (const w of fresh) {
    const r = await processWorkout(userId, w.id, client).catch(() => null);
    if (r && r.status !== "duplicate") processed++;
  }
  await patchUser(userId, { lastSyncAt: startedAt });
  return { processed };
}
