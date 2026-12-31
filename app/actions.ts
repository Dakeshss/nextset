"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { HevyClient } from "@/lib/hevy";
import { pool } from "@/lib/pool";
import { answerStuck, approveChange, buildRoutineRules, redoChange, refreshRoutines, rejectChange, setRoutineStatus, syncUser, undoChange } from "@/lib/process";
import { convertRuleUnits, doubleRangeFor, sanitizeRule } from "@/lib/rules/guess";
import { clearSession, requireUser } from "@/lib/session";
import { deleteUserData, getRules, patchUser, updateRules, type RoutineRules } from "@/lib/store";
import type { RuleConfig, RuleKind, Units } from "@/lib/types";

const KINDS: RuleKind[] = ["double", "linear", "rpe", "topset", "gzclp", "hold"];

function num(v: FormDataEntryValue | null, fallback?: number): number | undefined {
  if (v == null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export async function saveSetup(form: FormData) {
  const user = await requireUser();
  const units: Units = form.get("units") === "lb" ? "lb" : "kg";
  const askFirst = form.get("askFirst") === "on";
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
    const rr = await buildRoutineRules(client, r, existing.routines[r.id], units);
    // Increments are stored in the user's units: convert them, keep everything else (rules, sides, progress).
    if (unitsChanged) for (const er of Object.values(rr.exercises)) er.rule = convertRuleUnits(er.rule, user.units, units);
    rr.enabled = chosen.has(r.id);
    return rr;
  });
  await updateRules(user.userId, (rec) => {
    for (const rr of built) rec.routines[rr.routineId] = rr;
  });
  // A 20 kg bar isn't a 20 lb one: go back to the standard bar when the unit changes.
  await patchUser(user.userId, { units, askFirst, setupDone: true, ...(unitsChanged ? { bar: undefined } : {}) });
  await setRoutineStatus(user.userId, { on: built.filter((r) => r.enabled).map((r) => r.routineId), off: built.filter((r) => !r.enabled).map((r) => r.routineId) }, client, routines);
  revalidatePath("/dashboard");
  redirect("/dashboard?welcome=1");
}

export async function saveRoutineRules(form: FormData) {
  const user = await requireUser();
  const routineId = String(form.get("routineId"));
  let wasOn: boolean | undefined;
  const rec = await updateRules(user.userId, (rec) => {
    const rr = rec.routines[routineId];
    if (!rr) return;
    wasOn = rr.enabled;
    rr.enabled = form.get("enabled") === "on";
    rr.warmupsFollow = form.get("warmupsFollow") === "on";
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
      er.rule = sanitizeRule(rule, er.rule, user.units);
      if (kindChanged) er.state = {};
    }
  });
  const nowOn = rec.routines[routineId]?.enabled;
  if (wasOn !== undefined && nowOn !== wasOn) await setRoutineStatus(user.userId, nowOn ? { on: [routineId], off: [] } : { on: [], off: [routineId] });
  revalidatePath("/dashboard");
  redirect(`/routines/${routineId}?saved=1`);
}

/** Switch every weighted exercise (one routine, or all) to double progression. Holds stay holds. */
export async function useDoubleProgression(form: FormData) {
  const user = await requireUser();
  const only = form.get("routineId") ? String(form.get("routineId")) : null;
  let n = 0;
  await updateRules(user.userId, (rec) => {
    for (const rr of Object.values(rec.routines)) {
      if (only && rr.routineId !== only) continue;
      for (const er of Object.values(rr.exercises)) {
        if (er.rule.kind === "hold" || er.rule.kind === "double") continue;
        er.rule = { ...er.rule, kind: "double", ...doubleRangeFor(er.rule) };
        er.state = {};
        n++;
      }
    }
  });
  revalidatePath("/dashboard");
  redirect(only ? `/routines/${only}?saved=1` : `/settings?switched=${n}`);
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
