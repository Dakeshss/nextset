// End-to-end test against scripts/mock-hevy.mjs. Needs: npm i -D puppeteer-core, a local Chrome, and the env from the README.
import puppeteer from "puppeteer-core";
const APP = "http://localhost:3000", MOCK = "http://localhost:4010";
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const get = (p) => fetch(MOCK + p).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 420, height: 900 });
const settle = () => page.waitForFunction(() => !document.querySelector(".sk, [aria-busy=true]"), { timeout: 10000 }).then(() => sleep(250));
const text = async () => (await settle(), page.evaluate(() => document.body.innerText));
const click = async (label) => {
  const ok = await page.evaluate((l) => { const b = [...document.querySelectorAll("button,a")].find((x) => x.textContent.trim() === l); if (b) b.click(); return !!b; }, label);
  if (!ok) throw new Error("no button " + label);
  await page.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {});
};
const fire = async (id) => { const r = await get(`/_fire?w=${id}`); await sleep(1500); return r; };
const routineSets = async (tid) => (await get("/_state")).routine.exercises.find((e) => e.exercise_template_id === tid).sets.filter((s) => s.type === "normal");

try {
  await page.goto(APP + "/demo#progress", { waitUntil: "networkidle0" });
  check("demo page renders", (await text()).includes("beat the last one"));
  await page.goto(APP + "/progress", { waitUntil: "networkidle0" });
  check("progress requires sign-in", !page.url().includes("/progress"));

  await page.goto(APP + "/api/oauth/start", { waitUntil: "networkidle0" });
  check("OAuth lands on setup", page.url().includes("/setup"), page.url());
  check("setup lists the routine", (await text()).includes("Push A"));
  await click("Start progressing");
  check("setup saves → dashboard", page.url().includes("/dashboard"), page.url());
  let t = await text();
  check("home lists the routine's exercises", t.includes("Bench Press (Barbell)") && t.includes("Overhead Press (Barbell)") && t.includes("Waiting for its first workout"));

  // Workout 1: bench 12,12,12 @60 → 62.5; OHP 5,5,4 @40 → missed, held
  const f1 = await fire("W1");
  check("webhook accepted", f1.status === 200, JSON.stringify(f1));
  check("bench target raised in Hevy to 62.5", (await routineSets("BENCH")).every((s) => s.weight_kg === 62.5));
  check("OHP held at 40 after a miss", (await routineSets("OHP")).every((s) => s.weight_kg === 40));
  const st1 = (await get("/_state")).routine;
  check("NextSet note added, lifter's note kept", JSON.stringify(st1.exercises[0].pinned_notes.map((n) => n.content).slice(0, 1)) === '["Elbows tucked"]' && /^NextSet:/.test(st1.exercises[0].pinned_notes.at(-1).content));
  check("green light on routine title in Hevy", st1.title === "Push A 🟢", st1.title);
  check("dashboard shows title without badge", !(await (await fetch(APP + "/demo")).text()).includes("Push A 🟢"));
  const putsBefore = (await get("/_state")).puts.length;
  await fire("W1");
  check("duplicate webhook ignored", (await get("/_state")).puts.length === putsBefore);
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle0" });
  t = await text();
  check("home shows the change and the plates to load", t.includes("62.5 kg") && t.includes("Load 20 + 1.25 a side") && t.includes("+2.5 kg"));

  // User edits the routine in Hevy: adds an exercise
  await get("/_add");
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle0" });
  t = await text();
  const auto = t.includes("Triceps Pushdown");
  check("Refresh from Hevy button present", t.includes("Refresh from Hevy"));
  await sleep(31000); // past the 30 s guard set by the previous visit
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle0" });
  check("edit in Hevy shows on next dashboard visit (no button)", (await text()).includes("Triceps Pushdown (Cable)"));
  await click("Refresh from Hevy");
  await page.waitForFunction(() => document.body.innerText.includes("re-read from Hevy"), { timeout: 8000 }).catch(() => {});
  t = await text();
  check("refresh button works", t.includes("Triceps Pushdown (Cable)") && (await page.$$(".lift")).length === 3);
  check("refresh notice shown", t.includes("re-read from Hevy"), page.url() + " " + t.slice(0, 200).replace(/\n/g, " | "));
  await page.goto(APP + "/routines/R1", { waitUntil: "networkidle0" });
  t = await text();
  check("rules page has new exercise", t.includes("Triceps Pushdown"));
  await page.screenshot({ path: "/tmp/e2e/rules.png", fullPage: true });
  await page.goto(APP + "/routines/R1?preview=1", { waitUntil: "networkidle0" });
  t = await text();
  check("preview shows what NextSet would write", t.includes("already processed") && t.includes("Bench Press"));
  check("rules page hides fields the rule doesn't use", await page.evaluate(() => { const c = document.querySelector(".rule-card"); const vis = (sel) => getComputedStyle(c.querySelector(sel)).display !== "none"; return vis(".f-repMin") && !vis(".f-targetRpe") && !vis(".f-tier"); }));
  check("bench rule kept after refresh", t.includes("Bench Press"));

  // Workout 2 at new targets, all 12s → bench 65, pushdown progresses reps/weight
  await get("/_workout?id=W2&reps=12");
  await fire("W2");
  check("bench raised again to 65", (await routineSets("BENCH")).every((s) => s.weight_kg === 65));
  check("new exercise is progressed too", (await get("/_state")).puts.at(-1).routine.exercises.length === 3);

  await page.goto(APP + "/progress", { waitUntil: "networkidle0" });
  t = await text();
  check("progress page shows exercises", t.includes("Bench Press (Barbell)") && t.includes("Overhead Press"));
  check("bench hit 2 of 2", /Bench Press[\s\S]*?hit 2 of 2/.test(t));
  await page.screenshot({ path: "/tmp/e2e/progress.png", fullPage: true });

  // User removes OHP and moves pushdown first in Hevy
  const st = await get("/_state");
  await fetch(MOCK + "/_set", { method: "POST", body: JSON.stringify([st.routine.exercises[2], st.routine.exercises[0]]) });
  await sleep(31000);
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle0" });
  t = await text();
  check("removed exercise disappears, order follows Hevy", JSON.stringify(await page.$$eval(".lift-name", (e) => e.map((x) => x.textContent))) === '["Triceps Pushdown (Cable)","Bench Press (Barbell)"]');

  // A workout Hevy never sends a webhook for: opening the dashboard should still pick it up.
  const putsBeforeMissed = (await get("/_state")).puts.length;
  await get("/_workout?id=W9&reps=12&missed=1");
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle0" });
  t = await text();
  check("missed workout picked up just by opening the dashboard", (await get("/_state")).puts.length > putsBeforeMissed && t.includes("Updated in Hevy"));

  // Undo latest
  await page.goto(APP + "/dashboard", { waitUntil: "networkidle0" });
  const undo = async () => { await page.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Undo").click()); await page.waitForNetworkIdle({ idleTime: 700 }).catch(() => {}); await settle(); };
  await undo();
  await undo(); // the missed workout's change first, then W2's
  check("undo restores bench to 62.5", (await routineSets("BENCH")).every((s) => s.weight_kg === 62.5));
  await page.screenshot({ path: "/tmp/e2e/dashboard.png", fullPage: true });
} catch (e) {
  check("no crash", false, e.message);
  await page.screenshot({ path: "/tmp/e2e/crash.png", fullPage: true });
  console.log((await text()).slice(0, 800));
}
await browser.close();
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
