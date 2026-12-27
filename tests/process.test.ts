import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HevyClient } from "../lib/hevy";
import { approveChange, buildRoutineRules, previewRoutine, processWorkout, redoChange, refreshRoutines, setRoutineStatus, syncUser, undoChange } from "../lib/process";
import { getRules, listChanges, MemoryKV, saveUser, setKV, updateRules, type UserRecord, getKV, keys } from "../lib/store";
import type { ExerciseTemplate, Routine, Workout } from "../lib/types";

class FakeHevy {
  puts: Array<{ id: string; body: any }> = [];
  routines = new Map<string, Routine>();
  workouts = new Map<string, Workout>();
  templates: Record<string, ExerciseTemplate> = {
    BENCH: { id: "BENCH", title: "Bench Press (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "chest" },
    SQUAT: { id: "SQUAT", title: "Squat (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "quadriceps" },
    PLANK: { id: "PLANK", title: "Plank", type: "duration", equipment: "none", primary_muscle_group: "abdominals" },
  };
  events: Array<{ type: string; workout?: Workout }> = [];
  async getWorkout(id: string) {
    const w = this.workouts.get(id);
    if (!w) throw new Error("404");
    return structuredClone(w);
  }
  async getRoutine(id: string) {
    const r = this.routines.get(id);
    if (!r) throw Object.assign(new Error("404"), { status: 404 });
    return structuredClone(r);
  }
  /** Throw before ("before") or after ("after") the write lands, once, to simulate a crash. */
  crash: "before" | "after" | null = null;
  async putRoutine(id: string, body: any) {
    if (this.crash === "before") {
      this.crash = null;
      throw new Error("function killed");
    }
    this.puts.push({ id, body });
    const cur = this.routines.get(id)!;
    if (body.routine.exercises.some((e: any) => "notes" in e)) throw new Error("400: exercise notes is deprecated, use pinned_notes");
    this.routines.set(id, { ...cur, title: body.routine.title, exercises: body.routine.exercises.map((e: any, index: number) => ({ ...e, index, title: cur.exercises[index]?.title })) });
    if (this.crash === "after") {
      this.crash = null;
      throw new Error("function killed after the write");
    }
    return this.routines.get(id)!;
  }
  async getTemplate(id: string) {
    return this.templates[id];
  }
  async lastWorkoutFor(id: string) {
    return structuredClone([...this.workouts.values()].reverse().find((w) => w.routine_id === id) ?? null);
  }
  async exerciseHistory() {
    return [];
  }
  async workoutEventsSince() {
    return this.events;
  }
  async listRoutines() {
    return [...this.routines.values()];
  }
}

const routine = (): Routine => ({
  id: "R1",
  title: "Full body A",
  exercises: [
    { index: 0, title: "Bench Press (Barbell)", exercise_template_id: "BENCH", superset_id: null, rest_seconds: 180, notes: "Elbows tucked", pinned_notes: [{ id: "n1", content: "Elbows tucked" }, { id: "n2", content: "Slow eccentric" }], sets: [{ type: "warmup", weight_kg: 40, reps: 8 }, ...Array.from({ length: 3 }, () => ({ type: "normal", weight_kg: 60, reps: null, rep_range: { start: 8, end: 12 } }))] },
    { index: 1, title: "Squat (Barbell)", exercise_template_id: "SQUAT", superset_id: null, rest_seconds: 180, notes: null, sets: Array.from({ length: 5 }, () => ({ type: "normal", weight_kg: 100, reps: 5 })) },
    { index: 2, title: "Plank", exercise_template_id: "PLANK", superset_id: null, rest_seconds: 60, notes: null, sets: [{ type: "normal", duration_seconds: 60 }] },
  ],
});

const workout = (id: string, bench: number[], squat: number[], benchKg = 60, squatKg = 100): Workout => ({
  id,
  title: "Full body A",
  routine_id: "R1",
  start_time: "2026-12-21T09:00:00Z",
  exercises: [
    { exercise_template_id: "BENCH", sets: [{ type: "warmup", weight_kg: 40, reps: 8 }, ...bench.map((r) => ({ type: "normal", weight_kg: benchKg, reps: r }))] },
    { exercise_template_id: "SQUAT", sets: squat.map((r) => ({ type: "normal", weight_kg: squatKg, reps: r })) },
    { exercise_template_id: "PLANK", sets: [{ type: "normal", duration_seconds: 60 }] },
  ],
});

const user = (over: Partial<UserRecord> = {}): UserRecord => ({ userId: "U1", username: "lifter", profilePic: null, tokens: "x", units: "kg", askFirst: false, connectedAt: "2026-12-20T00:00:00Z", ...over });

let hevy: FakeHevy;
const client = () => hevy as unknown as HevyClient;

async function manage() {
  const rr = await buildRoutineRules(client(), routine(), undefined, "kg");
  await updateRules("U1", (r) => {
    r.routines.R1 = rr;
  });
}

beforeEach(async () => {
  setKV(new MemoryKV());
  hevy = new FakeHevy();
  hevy.routines.set("R1", routine());
  await saveUser(user());
});

describe("processWorkout", () => {
  it("writes the next session into the routine and keeps everything else", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    const r = await processWorkout("U1", "W1", client());
    expect(r.status).toBe("applied");
    expect(hevy.puts).toHaveLength(1);
    const ex = hevy.puts[0].body.routine.exercises;
    expect(ex[0].sets[0]).toMatchObject({ type: "warmup", weight_kg: 42.5 }); // warm-up follows 60 -> 62.5
    expect(ex[0].sets[1]).toMatchObject({ weight_kg: 62.5, rep_range: { start: 8, end: 12 } });
    expect(ex[0].pinned_notes.map((n: any) => n.content)).toEqual(["Elbows tucked", "Slow eccentric", expect.stringMatching(/^NextSet: /)]);
    expect(hevy.puts[0].body.routine.title).toBe("Full body A 🟢");
    expect(hevy.puts[0].body.routine).not.toHaveProperty("notes");
    expect(ex[1].sets.every((s: any) => s.weight_kg === 105)).toBe(true); // lower body +5
    expect(ex[2].sets[0]).toMatchObject({ duration_seconds: 60 });
    expect(ex[0].rest_seconds).toBe(180);
  });

  it("ignores duplicate webhooks", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    await processWorkout("U1", "W1", client());
    expect((await processWorkout("U1", "W1", client())).status).toBe("duplicate");
    expect(hevy.puts).toHaveLength(1);
  });

  it("skips routines the user hasn't turned on", async () => {
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    expect((await processWorkout("U1", "W1", client())).status).toBe("skipped");
    expect(hevy.puts).toHaveLength(0);
  });

  it("records a no-change session: weights untouched, a note on each logged exercise", async () => {
    await manage();
    const before = structuredClone(hevy.routines.get("R1")!);
    hevy.workouts.set("W1", workout("W1", [10, 10, 9], [5, 5, 5, 5, 4]));
    expect((await processWorkout("U1", "W1", client())).status).toBe("nochange");
    expect(hevy.puts).toHaveLength(1);
    const put = hevy.puts[0].body.routine;
    expect(put.title).toBe("Full body A 🟢");
    put.exercises.forEach((e: any, i: number) => {
      expect(e.sets.map((x: any) => x.weight_kg ?? null)).toEqual(before.exercises[i].sets.map((x) => x.weight_kg ?? null));
      const mine = (before.exercises[i].pinned_notes ?? []).map((n) => n.content);
      const notes = e.pinned_notes.map((n: any) => n.content);
      expect(notes.slice(0, mine.length)).toEqual(mine); // the lifter's own notes stay, in order
      if (e.exercise_template_id === "PLANK") expect(notes).toEqual(mine); // timed: no note
      else expect(notes.at(-1)).toMatch(/^NextSet: Did .*(Keep|Holding)/);
    });
    // Already green: turning on again doesn't write.
    await setRoutineStatus("U1", { on: ["R1"], off: [] }, client());
    expect(hevy.puts).toHaveLength(1);
    await setRoutineStatus("U1", { on: [], off: ["R1"] }, client());
    expect(hevy.puts[1].body.routine.title).toBe("Full body A");
    const rules = await getRules("U1");
    expect(rules.routines.R1.exercises["1:SQUAT"].state.fails).toBe(1);
  });

  it("releases the claim when something fails, so a retry works", async () => {
    await manage();
    await expect(processWorkout("U1", "missing", client())).rejects.toThrow();
    hevy.workouts.set("missing", workout("missing", [12, 12, 12], [5, 5, 5, 5, 5]));
    expect((await processWorkout("U1", "missing", client())).status).toBe("applied");
  });
});

describe("ask me first, approve and undo", () => {
  it("waits for approval, then applies", async () => {
    await saveUser(user({ askFirst: true }));
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    const r = await processWorkout("U1", "W1", client());
    expect(r.status).toBe("pending");
    expect(hevy.puts).toHaveLength(1); // status line only
    expect(hevy.puts[0].body.routine.title).toBe("Full body A 🟡");
    expect(hevy.puts[0].body.routine.exercises[0].sets[1].weight_kg).toBe(60);
    await approveChange("U1", r.changeId!, client());
    expect(hevy.puts).toHaveLength(2);
    expect(hevy.puts[1].body.routine.title).toBe("Full body A 🟢");
    expect((await listChanges("U1"))[0].status).toBe("applied");
  });

  it("undo puts back the old sets and note, keeping later edits made in Hevy", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    const r = await processWorkout("U1", "W1", client());
    // The lifter renames the routine in Hevy afterwards.
    hevy.routines.get("R1")!.title = "Full body A (renamed)";
    await undoChange("U1", r.changeId!, client());
    const last = hevy.puts.at(-1)!.body.routine;
    expect(last.title).toBe("Full body A (renamed)");
    expect(last.exercises[0].sets[1].weight_kg).toBe(60);
    expect(last.exercises[0].pinned_notes.map((n: any) => n.content)).toEqual(["Elbows tucked", "Slow eccentric"]);
    expect(last.exercises[1].sets[0].weight_kg).toBe(100);
    const rules = await getRules("U1");
    expect(rules.routines.R1.exercises["1:SQUAT"].state).toEqual({});
  });

  it("only allows undoing the newest change", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    const first = await processWorkout("U1", "W1", client());
    hevy.workouts.set("W2", workout("W2", [12, 12, 12], [5, 5, 5, 5, 5], 62.5, 105));
    await new Promise((r) => setTimeout(r, 5));
    expect((await processWorkout("U1", "W2", client())).status).toBe("applied");
    await expect(undoChange("U1", first.changeId!, client())).rejects.toThrow(/latest/);
  });
});

describe("syncUser", () => {
  it("catches up on workouts the webhook missed, but not ones from before connecting", async () => {
    await manage();
    const old = { ...workout("OLD", [12, 12, 12], [5, 5, 5, 5, 5]), created_at: "2026-12-01T00:00:00Z" } as Workout;
    const fresh = { ...workout("NEW", [12, 12, 12], [5, 5, 5, 5, 5]), created_at: "2026-12-21T00:00:00Z" } as Workout;
    hevy.workouts.set("OLD", old);
    hevy.workouts.set("NEW", fresh);
    hevy.events = [{ type: "updated", workout: fresh }, { type: "updated", workout: old }];
    expect((await syncUser("U1", client())).processed).toBe(1);
    expect(hevy.puts.filter((p) => p.body.routine.exercises.some((e: any) => e.pinned_notes?.some((n: any) => n.content.startsWith("NextSet:"))))).toHaveLength(1);
  });
});

describe("refreshRoutines", () => {
  it("picks up exercises added, removed and moved in Hevy, keeping rules and progress", async () => {
    await manage();
    await updateRules("U1", (r) => {
      const k = Object.keys(r.routines.R1.exercises).find((x) => x.endsWith(":SQUAT"))!;
      r.routines.R1.exercises[k].state = { fails: 1 };
      r.routines.R1.exercises[k].rule.increment = 10;
    });
    hevy.templates.ROW = { id: "ROW", title: "Bent Over Row (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "upper_back" };
    const old = routine();
    // Squat moves to the top, plank removed, row added, bench stays second.
    hevy.routines.set("R1", { ...old, exercises: [{ ...old.exercises[1], index: 0 }, { ...old.exercises[0], index: 1 }, { index: 2, title: "Bent Over Row (Barbell)", exercise_template_id: "ROW", superset_id: null, rest_seconds: 120, notes: null, sets: [{ type: "normal", weight_kg: 50, reps: 8 }] }] });
    hevy.routines.set("GONE", { id: "GONE", title: "x", exercises: [] });
    await refreshRoutines("U1", client());
    const ex = Object.values((await getRules("U1")).routines.R1.exercises).sort((a, b) => a.index - b.index);
    expect(ex.map((e) => e.templateId)).toEqual(["SQUAT", "BENCH", "ROW"]);
    expect(ex[0].state).toEqual({ fails: 1 });
    expect(ex[0].rule.increment).toBe(10);
    expect(ex[2].rule.kind).toBe("linear");
    expect((await getRules("U1")).routines.GONE).toBeUndefined();
  });
  it("drops a routine deleted in Hevy", async () => {
    await manage();
    hevy.routines.clear();
    expect((await refreshRoutines("U1", client())).removed).toBe(1);
    expect((await getRules("U1")).routines.R1).toBeUndefined();
  });
});

describe("left/right pairs", () => {
  it("progresses each side from its own sets, keeps them even, and writes to the right copy", async () => {
    hevy.templates.ROW = { id: "ROW", title: "Seated Row (Machine)", type: "weight_reps", equipment: "machine", primary_muscle_group: "upper_back" };
    const row = (i: number) => ({ index: i, title: "Seated Row (Machine)", exercise_template_id: "ROW", superset_id: null, rest_seconds: 90, notes: null, sets: [1, 2, 3].map(() => ({ type: "normal", weight_kg: 30, reps: null, rep_range: { start: 8, end: 12 } })) });
    hevy.routines.set("R1", { id: "R1", title: "Upper", exercises: [row(0), row(1)] });
    const rr = await buildRoutineRules(client(), hevy.routines.get("R1")!, undefined, "kg");
    await updateRules("U1", (r) => { r.routines.R1 = rr; });
    const w = (id: string, left: number[], right: number[]): Workout => ({ id, title: "Upper", routine_id: "R1", start_time: "2026-12-21T09:00:00Z", exercises: [
      { exercise_template_id: "ROW", sets: left.map((r) => ({ type: "normal", weight_kg: 30, reps: r })) },
      { exercise_template_id: "ROW", sets: right.map((r) => ({ type: "normal", weight_kg: 30, reps: r })) },
    ] });
    // Left tops the range, right doesn't: left waits.
    hevy.workouts.set("W1", w("W1", [12, 12, 12], [10, 10, 9]));
    expect((await processWorkout("U1", "W1", client())).status).toBe("nochange");
    const c1 = (await listChanges("U1", 5))[0];
    expect(c1.items.map((i) => i.side)).toEqual(["left", "right"]);
    expect(c1.items[0].heldForSide).toBe(true);
    // Both top it: both go up, each copy updated.
    hevy.workouts.set("W2", w("W2", [12, 12, 12], [12, 12, 12]));
    expect((await processWorkout("U1", "W2", client())).status).toBe("applied");
    const ex = hevy.puts.at(-1)!.body.routine.exercises;
    expect(ex[0].sets[0].weight_kg).toBeGreaterThan(30);
    expect(ex[1].sets[0].weight_kg).toBe(ex[0].sets[0].weight_kg);
    expect(ex[0].pinned_notes.at(-1).content).toMatch(/NextSet: \(left\)/);
    expect(ex[1].pinned_notes.at(-1).content).toMatch(/NextSet: \(right\)/);
  });
});

describe("green light in Hevy", () => {
  it("badges the title without touching the name, and swaps cleanly", async () => {
    const { withBadge, plainTitle } = await import("../lib/routine");
    expect(withBadge("Upper", "🟢")).toBe("Upper 🟢");
    expect(withBadge("Upper 🟢", "🟡")).toBe("Upper 🟡");
    expect(withBadge("Upper 🟡 🟢", null)).toBe("Upper");
    expect(plainTitle("Arms at home workout 🏋️ 🟢")).toBe("Arms at home workout 🏋️");
  });
  it("refresh adds the badge once to managed routines", async () => {
    await manage();
    await refreshRoutines("U1", client());
    expect(hevy.puts.map((p) => p.body.routine.title)).toEqual(["Full body A 🟢"]);
    await refreshRoutines("U1", client());
    expect(hevy.puts).toHaveLength(1);
    expect((await getRules("U1")).routines.R1.title).toBe("Full body A");
  });
});

describe("new routines in Hevy", () => {
  it("are listed for the dashboard but not managed until picked", async () => {
    await manage();
    hevy.routines.set("R2", { id: "R2", title: "Arms", exercises: [] });
    await refreshRoutines("U1", client());
    expect((await getRules("U1")).routines.R2).toBeUndefined();
    const { getUser } = await import("../lib/store");
    expect((await getUser("U1"))!.otherRoutines).toEqual([{ id: "R2", title: "Arms" }]);
  });
});


describe("interrupted runs", () => {
  const benchKg = () => hevy.routines.get("R1")!.exercises[0].sets.filter((x) => x.type === "normal").map((x) => x.weight_kg);
  const later = (min: number) => vi.setSystemTime(Date.now() + min * 60_000);
  afterEach(() => vi.useRealTimers());

  for (const when of ["before", "after"] as const) {
    it(`a run killed ${when} the Hevy write is finished once, never twice`, async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      await manage();
      hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
      hevy.crash = when;
      await expect(processWorkout("U1", "W1", client())).rejects.toThrow();
      // Hevy retries straight away: still claimed, so ignored.
      expect((await processWorkout("U1", "W1", client())).status).toBe("duplicate");
      later(4);
      const r = await processWorkout("U1", "W1", client());
      expect(r.reason).toBe("finished an interrupted run");
      expect(benchKg()).toEqual([62.5, 62.5, 62.5]); // up once, not twice
      expect(hevy.puts).toHaveLength(1);
      const c = (await listChanges("U1", 5))[0];
      expect(c.status).toBe("applied");
      const squat = Object.values((await getRules("U1")).routines.R1.exercises).find((e) => e.templateId === "SQUAT")!;
      expect(squat.state).toMatchObject({ fails: 0 });
      // And after that it's done for good.
      later(10);
      expect((await processWorkout("U1", "W1", client())).status).toBe("duplicate");
    });
  }

  it("a failure before anything is recorded lets the retry start fresh", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    const real = hevy.getRoutine.bind(hevy);
    let first = true;
    hevy.getRoutine = async (id: string) => {
      if (first) {
        first = false;
        throw new Error("Hevy 503");
      }
      return real(id);
    };
    await expect(processWorkout("U1", "W1", client())).rejects.toThrow();
    expect((await processWorkout("U1", "W1", client())).status).toBe("applied");
    expect(benchKg()).toEqual([62.5, 62.5, 62.5]);
  });
});

describe("guard against bad jumps", () => {
  it("won't write a typo'd increment to Hevy", async () => {
    await manage();
    await updateRules("U1", (r) => {
      for (const e of Object.values(r.routines.R1.exercises)) if (e.templateId === "BENCH") e.rule.increment = 25;
    });
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 4]));
    await processWorkout("U1", "W1", client());
    const c = (await listChanges("U1", 5))[0];
    const bench = c.items.find((i) => i.templateId === "BENCH")!;
    expect(bench.changed).toBe(false);
    expect(bench.reason).toMatch(/looks wrong/);
    expect(hevy.routines.get("R1")!.exercises[0].sets[1].weight_kg).toBe(60);
  });
});

describe("hourly catch-up at scale", () => {
  it("stops inside its time budget and carries on from there next run", async () => {
    vi.resetModules();
    const store = await import("../lib/store");
    store.setKV(new store.MemoryKV());
    for (let i = 0; i < 50; i++) await store.saveUser({ userId: `u${String(i).padStart(3, "0")}`, username: "x", profilePic: null, tokens: "t", units: "kg", askFirst: false, connectedAt: "2026-12-01T00:00:00Z", setupDone: true, disconnected: true });
    const { runSync } = await import("../lib/sync");
    let t = 0;
    const clock = () => (t += 1000); // every check costs 1 s of the 22 s budget
    const first = await runSync(clock);
    expect(first.visited).toBeGreaterThan(0);
    expect(first.visited).toBeLessThan(50);
    const cursor = (await store.getKV().get<{ next: number }>("sync/cursor"))!.value.next;
    expect(cursor).toBe(first.visited);
    t = 0;
    const second = await runSync(clock);
    expect((await store.getKV().get<{ next: number }>("sync/cursor"))!.value.next).toBe((cursor + second.visited) % 50);
  });
});

describe("redo after fixing a rule", () => {
  it("undo, change the range, redo: Hevy ends up as if the rule had been right", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    const first = await processWorkout("U1", "W1", client());
    expect(first.status).toBe("applied");
    await undoChange("U1", first.changeId!, client());
    // Range was wrong: should have been 10-15, so 12s don't earn the jump.
    await updateRules("U1", (r) => {
      for (const e of Object.values(r.routines.R1.exercises)) if (e.templateId === "BENCH") Object.assign(e.rule, { repMin: 10, repMax: 15 });
    });
    const again = await redoChange("U1", first.changeId!, client());
    expect(again.status).toBe("applied"); // squat still progresses
    const bench = hevy.routines.get("R1")!.exercises[0].sets.filter((x) => x.type === "normal");
    expect(bench.map((x) => x.weight_kg)).toEqual([60, 60, 60]);
    const list = await listChanges("U1", 5);
    expect(list.filter((c) => c.workoutId === "W1" && c.status === "applied")).toHaveLength(1);
    await expect(redoChange("U1", first.changeId!, client())).rejects.toThrow();
  });
});

describe("redo never counts a session twice", () => {
  it("redoing a no-change session (twice) keeps the miss count at 1", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [7, 7, 7], [5, 5, 5, 5, 4])); // below range + a linear miss
    const r1 = await processWorkout("U1", "W1", client());
    expect(r1.status).toBe("nochange");
    const state = async () => Object.fromEntries(Object.values((await getRules("U1")).routines.R1.exercises).map((e) => [e.templateId, e.state]));
    const after1 = await state();
    const r2 = await redoChange("U1", r1.changeId!, client());
    expect(r2.status).toBe("nochange");
    const r3 = await redoChange("U1", r2.changeId!, client());
    expect(r3.status).toBe("nochange");
    expect(await state()).toEqual(after1);
    expect(hevy.routines.get("R1")!.exercises[0].sets[1].weight_kg).toBe(60); // never deloaded
  });
});

describe("warm-ups setting", () => {
  it("leaves warm-ups alone when the routine turns it off", async () => {
    await manage();
    await updateRules("U1", (r) => {
      r.routines.R1.warmupsFollow = false;
    });
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    await processWorkout("U1", "W1", client());
    expect(hevy.routines.get("R1")!.exercises[0].sets[0].weight_kg).toBe(40);
  });
});

describe("equipment learning", () => {
  it("remembers logged weights and uses an entered machine stack", async () => {
    await manage();
    await updateRules("U1", (r) => {
      for (const e of Object.values(r.routines.R1.exercises)) if (e.templateId === "BENCH") e.stack = [55, 60, 67];
    });
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    await processWorkout("U1", "W1", client());
    expect(hevy.routines.get("R1")!.exercises[0].sets[1].weight_kg).toBe(67); // next pin, not 62.5
    const squat = Object.values((await getRules("U1")).routines.R1.exercises).find((e) => e.templateId === "SQUAT")!;
    expect(squat.seenKg).toEqual([100]);
  });
});

describe("preview", () => {
  it("after an undo, doesn't count the same session twice", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [7, 7, 7], [5, 5, 5, 5, 4])); // bench misses
    expect((await processWorkout("U1", "W1", client())).status).toBe("nochange");
    // The same workout processed a second time (as an early version of Redo did), then undone.
    await getKV().delete(keys.processed("U1", "W1"));
    const again = await processWorkout("U1", "W1", client());
    expect(again.status).toBe("applied"); // counted as two misses: a deload
    await undoChange("U1", again.changeId!, client());
    const p = (await previewRoutine("U1", "R1", client()))!;
    expect(p.written).toBeNull();
    expect(p.items.find((i) => i.templateId === "BENCH")!.reason).toMatch(/miss 1 of 2/);
  });
  it("shows the next session without writing, then what was really written", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 4]));
    const rulesBefore = JSON.stringify(await getRules("U1"));
    const p = (await previewRoutine("U1", "R1", client()))!;
    expect(p.written).toBeNull();
    const bench = p.items.find((i) => i.templateId === "BENCH")!;
    expect(bench.after.filter((s) => s.type === "normal").map((s) => s.weight_kg)).toEqual([62.5, 62.5, 62.5]);
    expect(hevy.puts).toHaveLength(0);
    expect(JSON.stringify(await getRules("U1"))).toBe(rulesBefore);

    await processWorkout("U1", "W1", client());
    const after = (await previewRoutine("U1", "R1", client()))!;
    expect(after.written).toBe("applied");
    expect(after.items.find((i) => i.templateId === "BENCH")!.changed).toBe(true);
    // The miss is reported as it was counted, not once more.
    expect(after.items.find((i) => i.templateId === "SQUAT")!.reason).toMatch(/miss 1 of 3/);
  });
});
