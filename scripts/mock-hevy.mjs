// A stand-in for Hevy's OAuth and API, for local end-to-end testing only.
import http from "node:http";
import { createHmac } from "node:crypto";

const PORT = Number(process.env.MOCK_PORT || 4010);
const APP = process.env.APP_URL || "http://localhost:3000";
const SECRET = process.env.HEVY_CLIENT_SECRET || "test-secret";
const state = {
  puts: [],
  routine: {
    id: "R1", title: "Push A", folder_id: null,
    exercises: [
      { index: 0, title: "Bench Press (Barbell)", exercise_template_id: "BENCH", superset_id: null, rest_seconds: 180, pinned_notes: [{ id: "n1", content: "Elbows tucked" }],
        sets: [{ index: 0, type: "warmup", weight_kg: 40, reps: 8 }, ...[1, 2, 3].map((i) => ({ index: i, type: "normal", weight_kg: 60, reps: null, rep_range: { start: 8, end: 12 } }))] },
      { index: 1, title: "Overhead Press (Barbell)", exercise_template_id: "OHP", superset_id: null, rest_seconds: 120, pinned_notes: [],
        sets: [1, 2, 3].map((i) => ({ index: i, type: "normal", weight_kg: 40, reps: 5 })) },
    ],
  },
  workouts: {
    // MOCK_DAYS_AGO=20 makes this an old workout, to test coming back after time off.
    W1: { id: "W1", title: "Push A", routine_id: "R1", created_at: new Date(Date.now() - Number(process.env.MOCK_DAYS_AGO || 0) * 864e5).toISOString(),
      exercises: [
        { exercise_template_id: "BENCH", sets: [{ type: "warmup", weight_kg: 40, reps: 8 }, ...[12, 12, 12].map((r) => ({ type: "normal", weight_kg: 60, reps: r }))] },
        { exercise_template_id: "OHP", sets: [5, 5, 4].map((r) => ({ type: "normal", weight_kg: 40, reps: r })) },
      ] },
  },
};
const templates = {
  BENCH: { id: "BENCH", title: "Bench Press (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "chest" },
  PUSHDOWN: { id: "PUSHDOWN", title: "Triceps Pushdown (Cable)", type: "weight_reps", equipment: "machine", primary_muscle_group: "triceps" },
  OHP: { id: "OHP", title: "Overhead Press (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "shoulders" },
};
templates.PULLUP = { id: "PULLUP", title: "Pull Up", type: "bodyweight_reps", equipment: "none", primary_muscle_group: "lats" };
let tokenN = 0;
const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const auth = (req) => (req.headers.authorization || "").startsWith("Bearer tok");

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  let body = "";
  for await (const c of req) body += c;
  if (url.pathname === "/oauth/authorize") {
    const back = new URL(url.searchParams.get("redirect_uri"));
    back.searchParams.set("code", "CODE123");
    back.searchParams.set("state", url.searchParams.get("state"));
    res.writeHead(302, { location: back.toString() }); return res.end();
  }
  if (url.pathname === "/api/token") {
    tokenN++;
    return json(res, 200, { access_token: `tok${tokenN}`, refresh_token: `ref${tokenN}`, expires_in: 3600, token_type: "Bearer", user_id: "U-TEST", username: "test_lifter", profile_pic: null });
  }
  if (url.pathname === "/_state") return json(res, 200, state);
  if (url.pathname === "/_add") {
    // Simulate the user adding an exercise to the routine in the Hevy app.
    state.routine.exercises.push({ index: state.routine.exercises.length, title: "Triceps Pushdown (Cable)", exercise_template_id: "PUSHDOWN", superset_id: null, rest_seconds: 90, pinned_notes: [],
      sets: [1, 2, 3].map((i) => ({ index: i, type: "normal", weight_kg: 25, reps: null, rep_range: { start: 10, end: 15 } })) });
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/_set") {
    // Replace the routine's exercise list (simulates removing/reordering in the Hevy app).
    state.routine.exercises = JSON.parse(body).map((e, i) => ({ ...e, index: i }));
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/_workout") {
    // Log another session at whatever the routine says now, hitting `reps` on every set.
    // note= is something the lifter typed on the first exercise; Hevy copies the routine's own notes in beside it.
    const note = url.searchParams.get("note");
    const id = url.searchParams.get("id"); const reps = Number(url.searchParams.get("reps") || 12);
    state.workouts[id] = { id, title: "Push A", routine_id: "R1", created_at: new Date().toISOString(), missed: url.searchParams.get("missed") === "1",
      exercises: state.routine.exercises.map((e, i) => ({ exercise_template_id: e.exercise_template_id, pinned_notes: [...(e.pinned_notes ?? []), ...(note && i === 0 ? [{ content: note }] : [])], sets: e.sets.map((x) => ({ type: x.type, weight_kg: x.weight_kg, reps: x.type === "warmup" ? x.reps : reps })) })) };
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/_free") {
    // A workout built as they went: no routine. sets=BENCH:60x12,60x12;PULLUP:0x8
    const id = url.searchParams.get("id");
    const exercises = url.searchParams.get("sets").split(";").map((e) => { const [t, s] = e.split(":"); return { exercise_template_id: t, title: templates[t]?.title, sets: s.split(",").map((x) => { const [kg, reps] = x.split("x").map(Number); return { type: "normal", weight_kg: kg || null, reps }; }) }; });
    state.workouts[id] = { id, title: "Workout", created_at: new Date().toISOString(), missed: true, exercises };
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/_fire") {
    const payload = JSON.stringify({ type: "workout.created", workoutId: url.searchParams.get("w") || "W1", userId: "U-TEST" });
    const sig = "sha256=" + createHmac("sha256", SECRET).update(payload).digest("hex");
    const r = await fetch(`${APP}/api/webhook`, { method: "POST", headers: { "content-type": "application/json", "hevy-signature": sig }, body: payload });
    return json(res, 200, { status: r.status, body: await r.text() });
  }
  if (!auth(req)) return json(res, 401, { error: "unauthorized" });
  if (url.pathname === "/v1/routines" && req.method === "GET") return json(res, 200, { page: 1, page_count: 1, routines: [state.routine] });
  if (url.pathname === "/v1/routines/R1" && req.method === "GET") return json(res, 200, { routine: state.routine });
  if (url.pathname === "/v1/routines/R1" && req.method === "PUT") {
    const b = JSON.parse(body);
    if (b.routine.exercises.some((e) => "notes" in e)) return json(res, 400, { error: "exercise notes is deprecated; send pinned_notes" });
    state.puts.push(b);
    state.routine = { ...state.routine, title: b.routine.title, exercises: b.routine.exercises.map((e, i) => ({ ...e, index: i, title: state.routine.exercises[i]?.title })) };
    return json(res, 200, { routine: [state.routine] });
  }
  if (url.pathname === "/v1/workouts" && req.method === "GET") return json(res, 200, { page: 1, page_count: 1, workouts: Object.values(state.workouts).reverse() });
  // Workouts made with /_workout?missed=1 never get a webhook: only the events list knows them.
  if (url.pathname === "/v1/workouts/events") return json(res, 200, { page: 1, page_count: 1, events: Object.values(state.workouts).filter((w) => w.missed).map((w) => ({ type: "updated", workout: w })) });
  const w = url.pathname.match(/^\/v1\/workouts\/(\w+)$/);
  if (w) return state.workouts[w[1]] ? json(res, 200, state.workouts[w[1]]) : json(res, 404, { error: "nf" });
  const t = url.pathname.match(/^\/v1\/exercise_templates\/(\w+)$/);
  if (t) return json(res, 200, templates[t[1]]);
  const h = url.pathname.match(/^\/v1\/exercise_history\/(\w+)$/);
  if (h) return json(res, 200, { exercise_history: Object.values(state.workouts).flatMap((w) => w.exercises.filter((e) => e.exercise_template_id === h[1]).flatMap((e) => e.sets.map((x) => ({ workout_id: w.id, workout_start_time: w.created_at, exercise_template_id: h[1], weight_kg: x.weight_kg, reps: x.reps, set_type: x.type })))) });
  json(res, 404, { error: "no route " + url.pathname });
}).listen(PORT, () => console.log("mock hevy on", PORT));
