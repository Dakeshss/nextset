import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HevyClient } from "../lib/hevy";
import { answerStuck, applyRange, approveChange, buildRoutineRules, easeBackIn, previewRoutine, processWorkout, redoChange, refreshRoutines, sameRange, setRoutineStatus, syncUser, undoChange } from "../lib/process";
import { guessRule, readRange } from "../lib/rules/guess";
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
  async latestWorkout() {
    this.latestCalls++;
    return structuredClone([...this.workouts.values()].sort((a, b) => (a.start_time ?? "").localeCompare(b.start_time ?? "")).at(-1) ?? null);
  }
  latestCalls = 0;
  async lastWorkoutFor(id: string) {
    return structuredClone([...this.workouts.values()].reverse().find((w) => w.routine_id === id) ?? null);
  }
  async exerciseHistory() {
    return [];
  }
  async recentWorkouts() {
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

describe("comeback after time off", () => {
  const T0 = Date.parse("2026-12-21T09:00:00Z"); // when workout() says it started
  const later = (days: number) => T0 + days * 864e5 + 3600e3;
  const kgs = (i: number) => hevy.routines.get("R1")!.exercises[i].sets.map((x) => x.weight_kg);
  const trained = async (bench = [10, 10, 9], squat = [5, 5, 5, 5, 4]) => {
    await manage();
    hevy.workouts.set("W1", workout("W1", bench, squat));
    await processWorkout("U1", "W1", client());
  };

  it("does nothing before two weeks, then lowers weights once with a note", async () => {
    await trained();
    const puts = hevy.puts.length;
    expect((await easeBackIn("U1", client(), later(13))).eased).toBe(0);
    expect(hevy.puts).toHaveLength(puts);

    expect((await easeBackIn("U1", client(), later(15))).eased).toBe(1);
    expect(kgs(0)).toEqual([37.5, 57.5, 57.5, 57.5]); // 5% off 60 = 57; warm-up follows
    expect(kgs(1)).toEqual([95, 95, 95, 95, 95]);
    const put = hevy.puts.at(-1)!.body.routine;
    expect(put.title).toBe("Full body A 🟢");
    expect(put.exercises[0].pinned_notes.map((n: any) => n.content)).toEqual(["Elbows tucked", "Slow eccentric", expect.stringMatching(/^NextSet: 15 days since your last workout\. Starting back at 57\.5 kg instead of 60 kg/)]);
    expect(put.exercises[2].sets[0]).toMatchObject({ duration_seconds: 60 }); // timed work untouched
    const [c] = await listChanges("U1", 5);
    expect(c).toMatchObject({ kind: "comeback", status: "applied", breakPct: 0.05 });

    // Every later sync during the same stretch leaves it alone, without even asking Hevy.
    const calls = hevy.latestCalls;
    expect((await easeBackIn("U1", client(), later(20))).eased).toBe(0);
    expect(hevy.latestCalls).toBe(calls);
    expect(hevy.puts).toHaveLength(puts + 1);
  });

  it("goes one step lighter if the break gets longer, measured from the original weight", async () => {
    await trained();
    await easeBackIn("U1", client(), later(15));
    expect((await easeBackIn("U1", client(), later(29))).eased).toBe(1);
    expect(kgs(1)[0]).toBe(90); // 10% off 100, not 10% off 95
    const st = (await getRules("U1")).routines.R1.exercises["1:SQUAT"].state;
    expect(st.comebackKg).toBe(100);
  });

  it("climbs back in bigger steps, stops at the old weight, then goes back to normal", async () => {
    await trained();
    await easeBackIn("U1", client(), later(60)); // 20% off: squat 80
    expect(kgs(1)[0]).toBe(80);
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      const w = workout(`B${i}`, [9, 9, 9], [5, 5, 5, 5, 5], kgs(0)[1]!, kgs(1)[0]!);
      hevy.workouts.set(w.id, w);
      await processWorkout("U1", w.id, client());
      seen.push(kgs(1)[0]!);
    }
    expect(seen).toEqual([90, 95, 100, 105]); // half the gap, then the normal +5, never past 100 on the way
    expect((await getRules("U1")).routines.R1.exercises["1:SQUAT"].state.comebackKg).toBeUndefined();
  });

  it("undo puts the old weights back and it isn't tried again for that break", async () => {
    await trained();
    await easeBackIn("U1", client(), later(15));
    const [c] = await listChanges("U1", 1);
    await undoChange("U1", c.id, client());
    expect(kgs(0)).toEqual([40, 60, 60, 60]);
    expect((await getRules("U1")).routines.R1.exercises["1:SQUAT"].state).toMatchObject({ fails: 1 });
    expect((await getRules("U1")).routines.R1.exercises["1:SQUAT"].state.comebackKg).toBeUndefined();
    expect((await easeBackIn("U1", client(), later(40))).eased).toBe(0);
    expect(kgs(1)[0]).toBe(100);
    await expect(redoChange("U1", c.id, client())).rejects.toThrow();
  });

  it("asks first when told to, and a new workout clears an unanswered one", async () => {
    await saveUser(user({ askFirst: true }));
    await trained();
    await easeBackIn("U1", client(), later(15));
    let [c] = await listChanges("U1", 1);
    expect(c.status).toBe("pending");
    expect(kgs(1)[0]).toBe(100);
    expect(hevy.routines.get("R1")!.title).toBe("Full body A 🟡");
    expect((await getRules("U1")).routines.R1.exercises["1:SQUAT"].state.comebackKg).toBeUndefined();

    hevy.workouts.set("W2", { ...workout("W2", [10, 10, 10], [5, 5, 5, 5, 4]), start_time: new Date(later(16)).toISOString() });
    await processWorkout("U1", "W2", client());
    c = (await listChanges("U1", 5)).find((x) => x.kind === "comeback")!;
    expect(c).toMatchObject({ status: "rejected", error: "superseded" });
    await expect(approveChange("U1", c.id, client())).rejects.toThrow();
  });

  it("approving a comeback applies it and remembers the old weight", async () => {
    await saveUser(user({ askFirst: true }));
    await trained();
    await easeBackIn("U1", client(), later(15));
    const [c] = await listChanges("U1", 1);
    await approveChange("U1", c.id, client());
    expect(kgs(1)[0]).toBe(95);
    expect((await getRules("U1")).routines.R1.exercises["1:SQUAT"].state.comebackKg).toBe(100);
  });

  it("leaves alone: switched off, a routine never trained with NextSet, and people still training elsewhere", async () => {
    await saveUser(user({ comeback: false }));
    await trained();
    expect((await easeBackIn("U1", client(), later(30))).eased).toBe(0);

    await saveUser(user());
    hevy.workouts.set("OTHER", { id: "OTHER", title: "Hotel gym", routine_id: null, start_time: new Date(later(25)).toISOString(), exercises: [] });
    expect((await easeBackIn("U1", client(), later(30))).eased).toBe(0);

    setKV(new MemoryKV());
    hevy = new FakeHevy();
    hevy.routines.set("R1", routine());
    hevy.workouts.set("OLD", workout("OLD", [10, 10, 10], [5, 5, 5, 5, 5]));
    await saveUser(user());
    await manage();
    expect((await easeBackIn("U1", client(), later(30))).eased).toBe(0);
    expect(hevy.puts).toHaveLength(0);
  });

  it("a crash after the write is finished later without easing twice", async () => {
    await trained();
    hevy.crash = "after";
    expect((await easeBackIn("U1", client(), later(15))).eased).toBe(0);
    expect(kgs(1)[0]).toBe(95);
    // Pretend the 3 minutes before a stuck run can be taken over have passed.
    const kv = getKV();
    const claim = (await kv.list(keys.processedAll("U1"))).find((k) => k.includes("break_"))!;
    await kv.set(claim, { at: "2026-01-01T00:00:00Z" });
    await easeBackIn("U1", client(), later(15));
    expect(kgs(1)[0]).toBe(95);
    expect((await listChanges("U1", 5)).filter((x) => x.kind === "comeback").map((x) => x.status)).toEqual(["applied"]);
    expect((await getRules("U1")).routines.R1.exercises["1:SQUAT"].state.comebackKg).toBe(100);
  });

  it("still eases a routine whose session was processed after the break was first checked", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [10, 10, 9], [5, 5, 5, 5, 4]));
    expect((await easeBackIn("U1", client(), later(20))).eased).toBe(0); // nothing seen yet
    await processWorkout("U1", "W1", client());
    expect((await easeBackIn("U1", client(), later(20))).eased).toBe(1);
    expect((await easeBackIn("U1", client(), later(20))).eased).toBe(0);
  });

  it("the hourly sync measures the break from the newest workout of any kind", async () => {
    await manage();
    const w = workout("W9", [10, 10, 9], [5, 5, 5, 5, 4]);
    hevy.workouts.set("W9", w);
    hevy.events = [{ type: "updated", workout: w }];
    await syncUser("U1", client());
    const u = (await getKV().get<UserRecord>(keys.user("U1")))!.value;
    expect(u.lastWorkoutAt).toBe("2026-12-21T09:00:00.000Z");
  });
});

describe("answering NextSet from inside Hevy", () => {
  const withNotes = (id: string, bench: number[], notes: string[], extra: Partial<Workout> = {}): Workout => {
    const w = { ...workout(id, bench, [5, 5, 5, 5, 5]), ...extra };
    w.exercises[0].pinned_notes = ["Elbows tucked", "Slow eccentric", ...notes].map((content) => ({ content }));
    return w;
  };
  const kg = (i: number) => hevy.routines.get("R1")!.exercises[i].sets.at(-1)!.weight_kg;
  const note = (i: number) => (hevy.routines.get("R1")!.exercises[i].pinned_notes ?? []).map((n) => n.content).find((n) => n.startsWith("NextSet:"));

  it("does what the note says, writes back what it understood, and leaves the other lifts alone", async () => {
    await manage();
    hevy.workouts.set("W1", withNotes("W1", [12, 12, 12], ["shoulder hurt"]));
    await processWorkout("U1", "W1", client());
    expect(kg(0)).toBe(60);
    expect(note(0)).toMatch(/You said it hurt/);
    expect(kg(1)).toBe(105);
    expect((await listChanges("U1", 1))[0].items[0].reply).toBe("hurt");
  });

  it("isn't fooled by notes that were already in the routine, or its own", async () => {
    const r = routine();
    r.exercises[0].pinned_notes = [{ content: "Stop if it hurts" }];
    hevy.routines.set("R1", r);
    await manage();
    const w = workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]);
    w.exercises[0].pinned_notes = [{ content: "Stop if it hurts" }, { content: "NextSet: You said it hurt" }];
    hevy.workouts.set("W1", w);
    await processWorkout("U1", "W1", client());
    expect(kg(0)).toBe(62.5);
  });

  it("reads a reply once when Hevy saves it into the routine, and hears it again when typed again", async () => {
    await manage();
    hevy.workouts.set("W0", workout("W0", [10, 10, 9], [5, 5, 5, 5, 5]));
    await processWorkout("U1", "W0", client()); // knows the standing notes now
    // They typed "too heavy" and let Hevy update the routine with it.
    hevy.routines.get("R1")!.exercises[0].pinned_notes = [{ content: "Elbows tucked" }, { content: "Slow eccentric" }, { content: "too heavy" }];
    hevy.workouts.set("W1", withNotes("W1", [9, 8, 8], ["too heavy"]));
    await processWorkout("U1", "W1", client());
    expect(kg(0)).toBe(57.5);
    // Next session the note is still there: old news.
    const w2 = withNotes("W2", [10, 10, 10], ["too heavy"]);
    for (const x of w2.exercises[0].sets) if (x.type === "normal") x.weight_kg = 57.5;
    hevy.workouts.set("W2", w2);
    await processWorkout("U1", "W2", client());
    expect(kg(0)).toBe(57.5);
    expect(note(0)).not.toMatch(/too heavy/);
  });

  it("a rough day in the workout description saves every lift from a miss", async () => {
    await manage();
    hevy.workouts.set("W1", withNotes("W1", [6, 5, 5], [], { description: "slept badly" }));
    await processWorkout("U1", "W1", client());
    expect((await getRules("U1")).routines.R1.exercises["0:BENCH"].state.fails ?? 0).toBe(0);
  });

  it("says which plates to load on a barbell, in the note and nowhere else", async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 4]));
    await processWorkout("U1", "W1", client());
    expect(note(0)).toMatch(/Next: 62\.5 kg, aim for 8-12 reps\. Load 20 \+ 1\.25 a side\.$/);
    expect(note(1)).not.toMatch(/Load/); // weight didn't change
    const [c] = await listChanges("U1", 1);
    expect(c.items[0].load).toBe("20 + 1.25 a side");
    expect(c.items[0].reason).not.toMatch(/Load/);
  });
  it("plate loading can be turned off", async () => {
    await saveUser(user({ plates: false }));
    await manage();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 4]));
    await processWorkout("U1", "W1", client());
    expect(note(0)).not.toMatch(/Load/);
  });
});

describe("a stuck lift", () => {
  const ready = async () => {
    await manage();
    hevy.workouts.set("W1", workout("W1", [10, 10, 9], [5, 5, 5, 5, 4]));
    await processWorkout("U1", "W1", client());
  };
  it("drop back: lighter now, remembers the old weight, undoes cleanly", async () => {
    await ready();
    await answerStuck("U1", "R1", "0:BENCH", "drop", client());
    expect(hevy.routines.get("R1")!.exercises[0].sets.map((s) => s.weight_kg)).toEqual([37.5, 55, 55, 55]);
    let er = (await getRules("U1")).routines.R1.exercises["0:BENCH"];
    expect(er.state.comebackKg).toBe(60);
    expect(er.stallSeen).toBeTruthy();
    const [c] = await listChanges("U1", 1);
    expect(c).toMatchObject({ kind: "reset", status: "applied" });
    await undoChange("U1", c.id, client());
    expect(hevy.routines.get("R1")!.exercises[0].sets.at(-1)!.weight_kg).toBe(60);
    er = (await getRules("U1")).routines.R1.exercises["0:BENCH"];
    expect(er.state.comebackKg).toBeUndefined();
  });
  it("wider range: changes the rule and Hevy together, and undo puts both back", async () => {
    await ready();
    await answerStuck("U1", "R1", "0:BENCH", "range", client());
    expect(hevy.routines.get("R1")!.exercises[0].sets.at(-1)).toMatchObject({ weight_kg: 60, rep_range: { start: 8, end: 15 } });
    expect((await getRules("U1")).routines.R1.exercises["0:BENCH"].rule.repMax).toBe(15);
    hevy.workouts.set("W2", workout("W2", [12, 12, 12], [5, 5, 5, 5, 5]));
    await processWorkout("U1", "W2", client());
    expect(hevy.routines.get("R1")!.exercises[0].sets.at(-1)!.weight_kg).toBe(60); // 12s aren't the top any more
  });
  it("undoing a wider range restores the rule", async () => {
    await ready();
    const before = (await getRules("U1")).routines.R1.exercises["0:BENCH"].rule;
    await answerStuck("U1", "R1", "0:BENCH", "range", client());
    await undoChange("U1", (await listChanges("U1", 1))[0].id, client());
    expect((await getRules("U1")).routines.R1.exercises["0:BENCH"].rule).toEqual(before);
    expect(hevy.routines.get("R1")!.exercises[0].sets.at(-1)!.rep_range).toEqual({ start: 8, end: 12 });
  });
  it("keep going writes nothing", async () => {
    await ready();
    const puts = hevy.puts.length;
    await answerStuck("U1", "R1", "0:BENCH", "keep", client());
    expect(hevy.puts).toHaveLength(puts);
  });
});

describe("choosing a rep range", () => {
  const heavy = sameRange({ min: 6, max: 8 });
  const rule = async (k: string) => (await getRules("U1")).routines.R1.exercises[k].rule;
  const ready = async () => {
    await manage();
    await updateRules("U1", (r) => void (r.routines.R1.enabled = true));
  };

  it("puts it on every weighted lift, in NextSet and in Hevy, and leaves the rest alone", async () => {
    await ready();
    const r = await applyRange("U1", heavy, ["R1"], client());
    expect(r).toEqual({ written: ["R1"], failed: [], lifts: 2 });
    expect(hevy.puts).toHaveLength(1);
    const now = hevy.routines.get("R1")!;
    expect(now.title).toBe("Full body A 🟢");
    expect(now.exercises[0].sets[0]).toMatchObject({ type: "warmup", weight_kg: 40, reps: 8 });
    for (const s of now.exercises[0].sets.slice(1)) expect(s).toMatchObject({ weight_kg: 60, rep_range: { start: 6, end: 8 } });
    for (const s of now.exercises[1].sets) expect(s).toMatchObject({ weight_kg: 100, rep_range: { start: 6, end: 8 } });
    expect(now.exercises[2]).toMatchObject({ sets: [{ duration_seconds: 60 }] });
    expect(await rule("0:BENCH")).toMatchObject({ kind: "double", repMin: 6, repMax: 8 });
    expect(await rule("1:SQUAT")).toMatchObject({ kind: "double", repMin: 6, repMax: 8 });
    expect((await rule("2:PLANK")).kind).toBe("hold");
    const [c] = await listChanges("U1", 1);
    expect(c).toMatchObject({ kind: "range", status: "applied", workoutTitle: "Full body A: 6-8 reps on 2 lifts" });
    // Elbow and tempo cues stay, and the note says why.
    expect(now.exercises[0].pinned_notes!.map((n) => n.content)).toEqual(["Elbows tucked", "Slow eccentric", "NextSet: You chose 6-8 reps. Same weight as before; it goes up once every set reaches 8."]);
  });

  it("the next workout is judged by the new range", async () => {
    await ready();
    await applyRange("U1", heavy, ["R1"], client());
    hevy.workouts.set("W1", workout("W1", [8, 8, 8], [6, 6, 6, 6, 6]));
    await processWorkout("U1", "W1", client());
    const now = hevy.routines.get("R1")!;
    expect(now.exercises[0].sets.at(-1)!.weight_kg).toBe(62.5);
    expect(now.exercises[1].sets.at(-1)!.weight_kg).toBe(100);
  });

  it("undo puts the reps, notes and rules back", async () => {
    await ready();
    const before = hevy.routines.get("R1")!;
    const rules = [await rule("0:BENCH"), await rule("1:SQUAT")];
    await applyRange("U1", heavy, ["R1"], client());
    await undoChange("U1", (await listChanges("U1", 1))[0].id, client());
    const now = hevy.routines.get("R1")!;
    now.exercises.forEach((e, i) => expect(e.sets.map((s) => [s.weight_kg, s.reps, s.rep_range?.start, s.rep_range?.end])).toEqual(before.exercises[i].sets.map((s) => [s.weight_kg ?? null, s.reps ?? null, s.rep_range?.start, s.rep_range?.end])));
    expect(now.exercises[0].pinned_notes!.map((n) => n.content)).toEqual(["Elbows tucked", "Slow eccentric"]);
    expect([await rule("0:BENCH"), await rule("1:SQUAT")]).toEqual(rules);
  });

  it("changes nothing anywhere when Hevy won't take it, and picks up a write that did land", async () => {
    await ready();
    const rules = await rule("0:BENCH");
    const put = hevy.putRoutine.bind(hevy);
    hevy.putRoutine = async () => {
      throw new Error("503");
    };
    expect(await applyRange("U1", heavy, ["R1"], client())).toEqual({ written: [], failed: ["R1"], lifts: 0 });
    expect(await rule("0:BENCH")).toEqual(rules);
    expect((await listChanges("U1", 1))[0].status).toBe("error");
    hevy.putRoutine = put;
    hevy.crash = "after";
    expect((await applyRange("U1", heavy, ["R1"], client())).written).toEqual(["R1"]);
    expect(hevy.puts).toHaveLength(1);
    expect((await rule("0:BENCH")).repMax).toBe(8);
  });

  it("choosing the range a routine already has writes nothing", async () => {
    await ready();
    await applyRange("U1", heavy, ["R1"], client());
    expect(await applyRange("U1", heavy, ["R1"], client())).toEqual({ written: [], failed: [], lifts: 0 });
    expect(hevy.puts).toHaveLength(1);
  });

  it("leaves bodyweight lifts and programs with their own reps alone", async () => {
    await ready();
    hevy.templates.PULLUP = { id: "PULLUP", title: "Pull Up", type: "weight_reps", equipment: "none", primary_muscle_group: "lats" };
    const r = hevy.routines.get("R1")!;
    r.exercises[2] = { ...r.exercises[2], title: "Pull Up", exercise_template_id: "PULLUP", sets: [{ type: "normal", weight_kg: null, reps: 8 }] };
    await updateRules("U1", (x) => void (x.routines.R1.exercises["1:SQUAT"].rule = { ...x.routines.R1.exercises["1:SQUAT"].rule, kind: "gzclp", tier: "T1" }));
    expect((await applyRange("U1", heavy, ["R1"], client())).lifts).toBe(1);
    const now = hevy.routines.get("R1")!;
    expect(now.exercises[1].sets[0]).toMatchObject({ weight_kg: 100, reps: 5 });
    expect(now.exercises[1].sets[0].rep_range).toBeUndefined();
    expect(now.exercises[2].sets[0]).toMatchObject({ reps: 8 });
    expect(now.exercises[2].sets[0].rep_range).toBeUndefined();
  });

  it("weights waiting for approval still go in, with the new range", async () => {
    await saveUser(user({ askFirst: true }));
    await ready();
    hevy.workouts.set("W1", workout("W1", [12, 12, 12], [5, 5, 5, 5, 5]));
    await processWorkout("U1", "W1", client());
    const waiting = (await listChanges("U1", 1))[0];
    expect(waiting.status).toBe("pending");
    await applyRange("U1", heavy, ["R1"], client());
    expect(hevy.routines.get("R1")!.title).toBe("Full body A 🟡");
    expect(hevy.routines.get("R1")!.exercises[0].sets.at(-1)).toMatchObject({ weight_kg: 60, rep_range: { start: 6, end: 8 } });
    await approveChange("U1", waiting.id, client());
    const now = hevy.routines.get("R1")!;
    expect(now.title).toBe("Full body A 🟢");
    expect(now.exercises[0].sets.at(-1)).toMatchObject({ weight_kg: 62.5, rep_range: { start: 6, end: 8 } });
  });

  it("a jump to many more reps says what to do if the weight is too much", async () => {
    await ready();
    await applyRange("U1", sameRange({ min: 12, max: 15 }), ["R1"], client());
    const notes = hevy.routines.get("R1")!.exercises.map((e) => e.pinned_notes?.at(-1)?.content ?? "");
    expect(notes[0]).not.toContain("too heavy"); // 12 was already in reach
    expect(notes[1]).toContain("If 12 is too many, type “too heavy” here.");
  });

  it("reads the picker", () => {
    expect(readRange("6-8", null, null)).toEqual({ min: 6, max: 8 });
    expect(readRange("own", "9", "5")).toEqual({ min: 5, max: 9 });
    expect(readRange("own", "5", "5")).toEqual({ min: 5, max: 5 });
    for (const bad of [["routine", "", ""], [null, null, null], ["own", "", "8"], ["own", "0", "8"], ["own", "5", "99"], ["1-900", "", ""], ["__proto__", "", ""]]) expect(readRange(bad[0], bad[1], bad[2])).toBeUndefined();
  });

  it("a lift with no reps in Hevy starts on the chosen range; fixed reps stay fixed", () => {
    const ex = (reps: number | null) => ({ ...routine().exercises[1], sets: [{ type: "normal", weight_kg: 50, reps }] });
    expect(guessRule(ex(null), undefined, "kg", { min: 6, max: 8 })).toMatchObject({ kind: "double", repMin: 6, repMax: 8 });
    expect(guessRule(ex(null), undefined, "kg")).toMatchObject({ kind: "double", repMin: 8, repMax: 12 });
    expect(guessRule(ex(5), undefined, "kg", { min: 6, max: 8 })).toMatchObject({ kind: "linear", targetReps: 5 });
  });
});
