// One test for each bug found in the 29 December 2026 audit.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript, no types
import nextConfig from "../next.config.mjs";
import type { HevyClient } from "../lib/hevy";
import { homeModel } from "../lib/home";
import { goalReps, itemFills } from "../lib/plate";
import { pool } from "../lib/pool";
import { answerStuck, approveChange, buildRoutineRules, processWorkout, redoChange, refreshRoutines, syncUser } from "../lib/process";
import { getChange, getKV, getRules, getUser, keys, listChanges, MemoryKV, saveChange, saveUser, setKV, updateRules, type ChangeRecord, type UserRecord } from "../lib/store";
import type { Routine, Workout } from "../lib/types";
import { ago, shortDay, validTz } from "../lib/when";

const ROW = { type: "weight_reps", equipment: "barbell", primary_muscle_group: "chest" };
class Hevy {
  routines = new Map<string, Routine>();
  workouts = new Map<string, Workout>();
  puts: any[] = [];
  asked = 0;
  since: string[] = [];
  /** Number of times each call fails before it works. */
  fail: Record<string, number> = {};
  private trip(name: string, status = 500) {
    if ((this.fail[name] ?? 0) > 0) {
      this.fail[name]--;
      throw Object.assign(new Error(`${name} failed`), { status });
    }
  }
  async getWorkout(id: string) { this.trip("getWorkout"); return structuredClone(this.workouts.get(id)!); }
  async getRoutine(id: string) { this.trip("getRoutine"); return structuredClone(this.routines.get(id)!); }
  async putRoutine(id: string, body: any) {
    this.trip("putRoutine");
    this.puts.push(body.routine);
    this.routines.set(id, { ...this.routines.get(id)!, title: body.routine.title, exercises: body.routine.exercises.map((e: any, index: number) => ({ ...e, index, title: `Lift ${e.exercise_template_id}` })) });
    if (this.fail.putLanded) { this.fail.putLanded--; throw new Error("timed out after the write"); }
    return this.routines.get(id)!;
  }
  async getTemplate(id: string) { this.asked++; return { id, title: `Lift ${id}`, ...ROW } as any; }
  async exerciseHistory() { return []; }
  async latestWorkout() { return [...this.workouts.values()].at(-1) ?? null; }
  async listRoutines() { return [...this.routines.values()].map((r) => structuredClone(r)); }
  async recentWorkouts() {
    return [];
  }
  async workoutEventsSince(since: string) {
    this.since.push(since);
    return [...this.workouts.values()].filter((w: any) => w.created_at >= since).map((workout) => ({ type: "updated", workout })).reverse();
  }
}
const soon = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const routine = (id = "R1"): Routine => ({ id, title: `Day ${id}`, exercises: ["A", "B"].map((t, index) => ({ index, title: `Lift ${t}`, exercise_template_id: t, superset_id: null, rest_seconds: 90, notes: null, sets: [1, 2].map(() => ({ type: "normal", weight_kg: 50, reps: null, rep_range: { start: 8, end: 12 } })) })) }) as Routine;
const session = (id: string, reps: number, at: string, kg = 50, routine_id = "R1") => ({ id, title: "Day", routine_id, start_time: at, end_time: at, created_at: at, exercises: ["A", "B"].map((t) => ({ exercise_template_id: t, sets: [1, 2].map(() => ({ type: "normal", weight_kg: kg, reps })) })) }) as unknown as Workout;
const kgNow = (h: Hevy, i = 0) => h.routines.get("R1")!.exercises[i].sets[0].weight_kg;

let hevy: Hevy;
const c = () => hevy as unknown as HevyClient;
beforeEach(async () => {
  setKV(new MemoryKV());
  hevy = new Hevy();
  hevy.routines.set("R1", routine());
  await saveUser({ userId: "U", username: "x", profilePic: null, tokens: "x", units: "kg", askFirst: false, connectedAt: soon(-600), lastSyncAt: soon(-30), setupDone: true } as UserRecord);
  const rr = await buildRoutineRules(c(), routine(), undefined, "kg");
  await updateRules("U", (r) => void (r.routines.R1 = rr));
});

describe("a workout is never lost", () => {
  it("when Hevy fails while it's being read, the next check tries it again", async () => {
    hevy.workouts.set("W1", session("W1", 12, soon(-5)));
    hevy.fail.getWorkout = 1;
    const before = (await getUser("U"))!.lastSyncAt;
    expect((await syncUser("U", c())).processed).toBe(0);
    expect((await getUser("U"))!.lastSyncAt).toBe(before);
    expect((await syncUser("U", c())).processed).toBe(1);
    expect(kgNow(hevy)).toBe(52.5);
    expect((await getUser("U"))!.lastSyncAt! > before!).toBe(true);
  });

  it("when the write to Hevy fails, it's finished by a later check, once", async () => {
    hevy.workouts.set("W1", session("W1", 12, soon(-5)));
    hevy.fail.putRoutine = 1;
    await syncUser("U", c());
    expect((await listChanges("U"))[0].status).toBe("applying");
    // Still fresh: another check leaves it alone, and doesn't mark it as seen.
    const before = (await getUser("U"))!.lastSyncAt;
    await syncUser("U", c());
    expect((await getUser("U"))!.lastSyncAt).toBe(before);
    // A few minutes on, it has clearly died.
    const ch = (await getChange("U", (await listChanges("U"))[0].id))!;
    await saveChange({ ...ch, createdAt: soon(-10) });
    await getKV().set(keys.processed("U", "W1"), { at: soon(-10) });
    await syncUser("U", c());
    expect((await listChanges("U"))[0].status).toBe("applied");
    expect(kgNow(hevy)).toBe(52.5);
    await syncUser("U", c());
    expect(kgNow(hevy)).toBe(52.5);
  });

  it("looks a few minutes further back, in case Hevy listed it late", async () => {
    await syncUser("U", c());
    const seen = (await getUser("U"))!.lastSyncAt!;
    hevy.workouts.set("W1", session("W1", 12, new Date(Date.parse(seen) - 60_000).toISOString()));
    expect((await syncUser("U", c())).processed).toBe(1);
  });

  it("later workouts of the same routine wait for the one that failed, so they count in order", async () => {
    hevy.workouts.set("W1", session("W1", 12, soon(-20)));
    hevy.workouts.set("W2", session("W2", 12, soon(-5), 52.5));
    hevy.fail.getWorkout = 1;
    await syncUser("U", c());
    expect(kgNow(hevy)).toBe(50);
    expect((await syncUser("U", c())).processed).toBe(2);
    expect(kgNow(hevy)).toBe(55);
  });

  it("redo with Hevy down keeps the session", async () => {
    hevy.workouts.set("W1", session("W1", 9, soon(-5)));
    await syncUser("U", c());
    const id = (await listChanges("U"))[0].id;
    hevy.fail.getWorkout = 1;
    await expect(redoChange("U", id, c())).rejects.toThrow();
    expect((await listChanges("U"))[0]).toMatchObject({ id, status: "nochange" });
  });
});

describe("old news can't overwrite new", () => {
  it("a back-dated workout logged after a newer one doesn't set the next weights", async () => {
    hevy.workouts.set("NEW", session("NEW", 12, soon(-10)));
    await processWorkout("U", "NEW", c());
    hevy.workouts.set("OLD", session("OLD", 12, soon(-5000), 30));
    expect(await processWorkout("U", "OLD", c())).toMatchObject({ status: "skipped" });
    expect(kgNow(hevy)).toBe(52.5);
  });

  it("approving a change from before your latest session doesn't put its weights back", async () => {
    await saveUser({ ...(await getUser("U"))!, askFirst: true });
    hevy.workouts.set("W1", session("W1", 12, soon(-20)));
    const one = await processWorkout("U", "W1", c());
    const later = session("W2", 12, soon(-5), 60);
    hevy.workouts.set("W2", later);
    const two = await processWorkout("U", "W2", c());
    await approveChange("U", two.changeId!, c());
    expect(kgNow(hevy)).toBe(62.5);
    await approveChange("U", one.changeId!, c());
    expect(kgNow(hevy)).toBe(62.5);
    expect(await getChange("U", one.changeId!)).toMatchObject({ status: "rejected", error: "superseded" });
  });
});

describe("answering a stuck lift when Hevy misbehaves", () => {
  it("failed for good: nothing is left half-done, and the rule is as it was", async () => {
    const key = Object.keys((await getRules("U")).routines.R1.exercises)[0];
    const rule = (await getRules("U")).routines.R1.exercises[key].rule;
    hevy.fail.putRoutine = 5;
    await expect(answerStuck("U", "R1", key, "range", c())).rejects.toThrow();
    expect((await getRules("U")).routines.R1.exercises[key].rule).toEqual(rule);
    expect((await listChanges("U"))[0].status).toBe("error");
  });
  it("written but timed out: counted once, not dropped twice", async () => {
    const key = Object.keys((await getRules("U")).routines.R1.exercises)[0];
    hevy.fail.putLanded = 1;
    await answerStuck("U", "R1", key, "drop", c());
    expect(kgNow(hevy)).toBe(45);
    expect(hevy.puts).toHaveLength(1);
    expect((await listChanges("U"))[0].status).toBe("applied");
  });
});

describe("reading routines again", () => {
  it("keeps what was saved while Hevy was being read", async () => {
    const key = Object.keys((await getRules("U")).routines.R1.exercises)[0];
    const list = hevy.listRoutines.bind(hevy);
    hevy.listRoutines = async () => {
      const r = await list();
      await updateRules("U", (rec) => void Object.assign(rec.routines.R1.exercises[key], { stack: [45, 52, 59], stallSeen: "X", side: "none" }));
      return r;
    };
    await refreshRoutines("U", c());
    expect((await getRules("U")).routines.R1.exercises[key]).toMatchObject({ stack: [45, 52, 59], stallSeen: "X", side: "none" });
  });
  it("says whether anything is different, so Home only redraws when it needs to", async () => {
    await refreshRoutines("U", c());
    expect((await refreshRoutines("U", c())).changed).toBe(false);
    hevy.routines.get("R1")!.title = "Renamed 🟢";
    expect((await refreshRoutines("U", c())).changed).toBe(true);
  });
  it("looks exercise details up together and only once", async () => {
    let active = 0, most = 0;
    hevy.getTemplate = async (id: string) => {
      hevy.asked++;
      most = Math.max(most, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return { id, title: id, type: "weight_reps" } as any; // a custom exercise: no equipment
    };
    hevy.asked = 0;
    const big = { ...routine(), exercises: ["A", "B", "C", "D", "A"].map((t, index) => ({ ...routine().exercises[0], index, exercise_template_id: t })) };
    const first = await buildRoutineRules(c(), big, undefined, "kg");
    expect(hevy.asked).toBe(4);
    expect(most).toBeGreaterThan(1);
    await buildRoutineRules(c(), big, first, "kg");
    expect(hevy.asked).toBe(4);
  });
});

describe("Home tells the truth", () => {
  const model = async () => homeModel(await getRules("U"), await listChanges("U"), "kg");
  const withStatus = async (status: ChangeRecord["status"]) => {
    hevy.workouts.set("W1", session("W1", 12, soon(-5)));
    const r = await processWorkout("U", "W1", c());
    const full = (await getChange("U", r.changeId!))!;
    await saveChange({ ...full, status, items: full.items.map((i) => ({ ...i, stall: "No new best in 3 sessions" })) });
  };
  it("after an undo it says so, instead of describing weights that aren't there", async () => {
    await withStatus("undone");
    const m = await model();
    expect(m.next).toMatchObject({ status: "undone" });
    expect(m.next!.lifts[0]).toMatchObject({ to: 50, delta: 0, why: "You undid the change to 52.5 kg, so it's still 50 kg." });
    expect(m.stuck).toEqual([]);
  });
  it("and an update that stands still reads as before", async () => {
    await withStatus("applied");
    const m = await model();
    expect(m.next!.lifts[0]).toMatchObject({ to: 52.5, delta: 2.5 });
    expect(m.stuck.length).toBeGreaterThan(0);
  });
  it("sets with different reps are all shown, and the rim fills towards the range, not last time's reps", async () => {
    const r = routine();
    r.exercises[0].sets = [11, 7].map((reps) => ({ type: "normal", weight_kg: 50, reps }));
    hevy.routines.set("R1", r);
    await updateRules("U", (rec) => Object.values(rec.routines.R1.exercises).forEach((e) => (e.rule = { ...e.rule, kind: "double", repMin: 8, repMax: 12 })));
    const w = session("W1", 11, soon(-5));
    w.exercises[0].sets[1].reps = 7;
    hevy.workouts.set("W1", w);
    await processWorkout("U", "W1", c());
    const lift = (await model()).next!.lifts[0];
    expect(lift.sets).toBe("2 sets of 11, 7");
    expect(lift.fills.map((f) => Math.round(f * 100))).toEqual([92, 58]);
  });
  it("reads the goal from the session's own note", () => {
    expect(goalReps("Did 11, 7 at 53 kg (range 8-12). Below 8 reps.")).toBe(12);
    expect(goalReps("Did 5, 5, 4 at 40 kg (target 3x5).")).toBe(5);
    expect(goalReps("Set to hold.")).toBeUndefined();
    expect(itemFills({ before: [{ type: "normal", reps: 5 }], after: [], done: [{ weight_kg: 1, reps: 5 }], changed: false, ruleKind: "linear", reason: "" })).toEqual([1]);
  });
});

describe("dates are the lifter's own", () => {
  const TZ = "Australia/Adelaide";
  it("counts days by the calendar, not in blocks of 24 hours", () => {
    const now = Date.parse("2026-12-29T12:14:00Z"); // Tuesday 10:44 pm
    expect(ago("2026-12-27T13:11:00Z", now, TZ)).toBe("2 days ago"); // Sunday 11:41 pm: 47 hours before
    expect(ago("2026-12-28T13:00:00Z", now, TZ)).toBe("yesterday"); // Monday 11:30 pm: under 24 hours
    expect(ago("2026-12-28T14:00:00Z", now, TZ)).toBe("today"); // 12:30 am today
    expect(ago("2026-12-30T00:00:00Z", now, TZ)).toBe("today");
  });
  it("an early session isn't shown on the day before", () => expect(shortDay("2026-12-27T21:30:00Z", TZ)).toBe("28 Dec"));
  it("ignores a time zone that isn't one", () => {
    for (const bad of [undefined, "", "Mars/Base", "<script>", "x".repeat(99)]) expect(validTz(bad)).toBe("UTC");
    expect(validTz(TZ)).toBe(TZ);
  });
});

describe("pool", () => {
  it("keeps order, never runs more than n at once, and passes errors on", async () => {
    let active = 0, most = 0;
    const out = await pool([5, 1, 3, 2], 2, async (ms) => (most = Math.max(most, ++active), await new Promise((r) => setTimeout(r, ms)), active--, ms * 2));
    expect([out, most]).toEqual([[10, 2, 6, 4], 2]);
    await expect(pool([1], 3, async () => { throw new Error("no"); })).rejects.toThrow("no");
    expect(await pool([], 3, async () => 1)).toEqual([]);
  });
});

it("files served by the CDN carry the same security headers as the app", async () => {
  const toml = readFileSync("netlify.toml", "utf8");
  for (const group of await nextConfig.headers!()) for (const { key, value } of group.headers) expect(toml).toContain(`${key} = "${value}"`);
});
