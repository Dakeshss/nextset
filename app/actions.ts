"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { HevyClient } from "@/lib/hevy";
import { pool } from "@/lib/pool";
import { answerStuck, applyRange, approveChange, buildRoutineRules, redoChange, refreshRoutines, rejectChange, sameRange, setRoutineStatus, syncUser, undoChange } from "@/lib/process";
import { convertRuleUnits, rangeText, readRange, sanitizeRule } from "@/lib/rules/guess";
import { clearSession, requireUser } from "@/lib/session";
import { deleteUserData, getRules, patchUser, updateRules, type RoutineRules } from "@/lib/store";
import type { RuleConfig, RuleKind, Units } from "@/lib/types";

const KINDS: RuleKind[] = ["double", "linear", "rpe", "topset", "gzclp", "hold"];

function num(v: FormDataEntryValue | null, fallback?: number): number | undefined {
  if (v == null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** What the page after a range change needs to say: how many lifts, and how many routines Hevy didn't take. */
const rangeResult = (r: { lifts: number; failed: string[] }) => `&lifts=${r.lifts}${r.failed.length ? `&missed=${r.failed.length}` : ""}`;

export async function saveSetup(form: FormData) {
  const user = await requireUser();
  const units: Units = form.get("units") === "lb" ? "lb" : "kg";
  const askFirst = form.get("askFirst") === "on";
  const repRange = readRange(form.get("range"), form.get("rangeLow"), form.get("rangeHigh"));
  const chosen = new Set(form.getAll("routine").map(String));
  const client = new HevyClient(user.userId);
  let routines: Awaited<ReturnType<HevyClient["listRoutines"]>>;
  try {
    routines = await client.listRoutines();
  } catch (e) {
    console.error("setup: list routines", e);
    redirect("/setup?error=hevy");
  }
  const unitsChanged = units !== user.units;
  await patchUser(user.userId, { units, askFirst });
  const existing = await getRules(user.userId);
  const mine = routines.filter((r) => chosen.has(r.id) || existing.routines[r.id]);
  const built: RoutineRules[] = await pool(mine, 5, async (r) => {
    const rr = await buildRoutineRules(client, r, existing.routines[r.id], units, repRange);
    // Increments are stored in the user's units: convert them, keep everything else (rules, sides, progress).
    if (unitsChanged) for (const er of Object.values(rr.exercises)) er.rule = convertRuleUnits(er.rule, user.units, units);
    rr.enabled = chosen.has(r.id);
    return rr;
  });
  await updateRules(user.userId, (rec) => {
    for (const rr of built) rec.routines[rr.routineId] = rr;
  });
  // A 20 kg bar isn't a 20 lb one: go back to the standard bar when the unit changes.
  await patchUser(user.userId, { units, askFirst, repRange, setupDone: true, ...(unitsChanged ? { bar: undefined } : {}) });
  // The range goes on routines being added now. Ones already here keep theirs: Settings can change those.
  const added = built.filter((r) => r.enabled && !existing.routines[r.routineId]).map((r) => r.routineId);
  const ranged = repRange && added.length ? await applyRange(user.userId, sameRange(repRange), added, client, { justRead: routines }) : null;
  // Writing the range also put the 🟢 on, and `routines` is out of date for the ones it touched.
  const on = built.filter((r) => r.enabled && !ranged?.written.includes(r.routineId)).map((r) => r.routineId);
  await setRoutineStatus(user.userId, { on, off: built.filter((r) => !r.enabled).map((r) => r.routineId) }, client, routines.filter((r) => !ranged?.failed.includes(r.id)));
  revalidatePath("/dashboard");
  redirect(`/dashboard?welcome=1${ranged ? rangeResult(ranged) : ""}`);
}

export async function saveRoutineRules(form: FormData) {
  const user = await requireUser();
  const routineId = String(form.get("routineId"));
  let wasOn: boolean | undefined;
  let was: Record<string, RuleConfig> = {}; // rules whose rep range is new, as they were
  const rec = await updateRules(user.userId, (rec) => {
    const rr = rec.routines[routineId];
    if (!rr) return;
    wasOn = rr.enabled;
    rr.enabled = form.get("enabled") === "on";
    rr.warmupsFollow = form.get("warmupsFollow") === "on";
    was = {};
    for (const [k, er] of Object.entries(rr.exercises)) {
      const p = (f: string) => form.get(`${k}__${f}`);
      const kind = String(p("kind")) as RuleKind;
      if (!KINDS.includes(kind)) continue;
      const rule: RuleConfig = {
        kind,
        increment: num(p("increment"), er.rule.increment)!,
        roundStep: num(p("roundStep"), er.rule.roundStep)!,
        repMin: num(p("repMin")),
        repMax: num(p("repMax")),
        targetReps: num(p("targetReps")),
        targetRpe: num(p("targetRpe")),
        backoffPct: num(p("backoffPct")) != null ? num(p("backoffPct"))! / 100 : undefined,
        tier: p("tier") === "T2" ? "T2" : "T1",
        askFirst: p("askFirst") === "on",
      };
      const side = String(p("side") ?? "auto");
      er.side = side === "left" || side === "right" || side === "none" ? side : undefined;
      if (p("keepEvenShown")) er.keepEven = p("keepEven") === "on";
      // "45, 52, 59" in the user's units -> kg. Blank clears it.
      const stackText = String(p("stack") ?? "").trim();
      const perKg = user.units === "lb" ? 0.45359237 : 1;
      const stack = stackText
        .split(/[\s,;]+/)
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0 && n < 1000)
        .map((n) => Math.round(n * perKg * 1000) / 1000);
      er.stack = stack.length ? [...new Set(stack)].sort((a, b) => a - b).slice(0, 60) : undefined;
      const kindChanged = kind !== er.rule.kind;
      const before = er.rule;
      er.rule = sanitizeRule(rule, er.rule, user.units);
      if (kind === "double" && er.rule.repMin && er.rule.repMax && (kindChanged || er.rule.repMin !== before.repMin || er.rule.repMax !== before.repMax)) was[k] = before;
      if (kindChanged) er.state = {};
    }
  });
  const nowOn = rec.routines[routineId]?.enabled;
  if (wasOn !== undefined && nowOn !== wasOn) await setRoutineStatus(user.userId, nowOn ? { on: [routineId], off: [] } : { on: [], off: [routineId] });
  // A new rep range has to reach Hevy too, or the workout still asks for the old reps.
  let hevy = "";
  if (nowOn && Object.keys(was).length) {
    const r = await applyRange(user.userId, (k, er) => (was[k] ? { min: er.rule.repMin!, max: er.rule.repMax! } : undefined), [routineId], undefined, { was });
    hevy = r.failed.length ? "&reps=failed" : r.written.length ? "&reps=written" : "";
    if (r.failed.length)
      await updateRules(user.userId, (rec) => {
        for (const [k, rule] of Object.entries(was)) if (rec.routines[routineId]?.exercises[k]) rec.routines[routineId].exercises[k].rule = rule;
      });
  }
  revalidatePath("/dashboard");
  redirect(`/routines/${routineId}?saved=1${hevy}`);
}

/** The rep range for lifts from now on and, if they tick the box, for the ones already in NextSet. */
export async function saveRange(form: FormData) {
  const user = await requireUser();
  const range = readRange(form.get("range"), form.get("rangeLow"), form.get("rangeHigh"));
  if (form.get("range") === "own" && !range) redirect("/settings?error=range#reps");
  await patchUser(user.userId, { repRange: range });
  let result = "";
  if (range && form.get("existing") === "on") {
    const on = Object.values((await getRules(user.userId)).routines).filter((r) => r.enabled);
    result = rangeResult(await applyRange(user.userId, sameRange(range), on.map((r) => r.routineId)));
    revalidatePath("/dashboard");
  }
  revalidatePath("/settings");
  redirect(`/settings?range=${range ? rangeText(range) : "routine"}${result}#reps`);
}

export async function toggleRoutine(form: FormData) {
  const user = await requireUser();
  const id = String(form.get("routineId"));
  const rec = await updateRules(user.userId, (rec) => {
    if (rec.routines[id]) rec.routines[id].enabled = !rec.routines[id].enabled;
  });
  const on = rec.routines[id]?.enabled;
  await setRoutineStatus(user.userId, on ? { on: [id], off: [] } : { on: [], off: [id] });
  revalidatePath("/settings");
}

export async function saveSettings(form: FormData) {
  const user = await requireUser();
  const bar = Number(form.get("bar"));
  await patchUser(user.userId, {
    askFirst: form.get("askFirst") === "on",
    comeback: form.get("comeback") === "on",
    plates: form.get("plates") === "on",
    ...([20, 15, 10, 45, 35, 33].includes(bar) ? { bar } : {}),
  });
  revalidatePath("/settings");
  redirect("/settings?saved=1");
}

/** What to do about a lift that has stopped improving. */
export async function answerStuckLift(form: FormData) {
  const user = await requireUser();
  const choice = String(form.get("choice"));
  if (choice !== "drop" && choice !== "range" && choice !== "keep") return;
  try {
    await answerStuck(user.userId, String(form.get("routineId")), String(form.get("key")), choice);
  } catch (e) {
    console.error("stuck lift", e);
    redirect(`/dashboard?error=${/too light/.test((e as Error).message) ? "light" : "action"}`);
  }
  revalidatePath("/dashboard");
}

async function changeAction(form: FormData, fn: (userId: string, id: string) => Promise<void>) {
  const user = await requireUser();
  const id = String(form.get("changeId"));
  try {
    await fn(user.userId, id);
  } catch (e) {
    console.error("change action", id, e);
    const msg = (e as Error).message;
    redirect(`/dashboard?error=${/latest change/.test(msg) ? "undo-latest" : /not waiting/.test(msg) ? "not-pending" : "action"}`);
  }
  revalidatePath("/dashboard");
}

export async function approve(form: FormData) {
  await changeAction(form, (u, id) => approveChange(u, id));
}
export async function reject(form: FormData) {
  await changeAction(form, (u, id) => rejectChange(u, id));
}
export async function undo(form: FormData) {
  await changeAction(form, (u, id) => undoChange(u, id));
}

export async function redo(form: FormData) {
  await changeAction(form, async (u, id) => {
    await redoChange(u, id);
  });
}

export async function syncNow() {
  const user = await requireUser();
  let n = 0;
  try {
    n = (await syncUser(user.userId)).processed;
  } catch (e) {
    console.error("sync now", e);
    redirect("/dashboard?error=sync");
  }
  revalidatePath("/dashboard");
  redirect(`/dashboard?synced=${n}`);
}

export async function refreshNow() {
  const user = await requireUser();
  try {
    await refreshRoutines(user.userId);
  } catch (e) {
    console.error("refresh now", e);
    redirect("/dashboard?error=refresh");
  }
  revalidatePath("/dashboard");
  redirect("/dashboard?refreshed=1");
}

export async function signOut() {
  await clearSession();
  redirect("/");
}

/** Cancel every session on every device (e.g. a lost phone). */
export async function signOutEverywhere() {
  const user = await requireUser();
  await patchUser(user.userId, { sessionVersion: (user.sessionVersion ?? 0) + 1 });
  await clearSession();
  redirect("/");
}

export async function deleteEverything(form: FormData) {
  const user = await requireUser();
  if (form.get("confirm") !== "on") redirect("/settings?error=confirm");
  // Take NextSet's status line off the routines before forgetting them.
  const ids = Object.keys((await getRules(user.userId)).routines);
  await setRoutineStatus(user.userId, { on: [], off: ids }).catch(() => {});
  await deleteUserData(user.userId);
  await clearSession(); // the user record is gone, so no old cookie can sign back in
  redirect("/?deleted=1");
}
