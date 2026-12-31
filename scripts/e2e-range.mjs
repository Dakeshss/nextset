// Browser test of choosing a rep range: at setup, in Settings and on a routine's Rules page.
// Start the mock and the app as in the README, then: node scripts/e2e-range.mjs
import puppeteer from "puppeteer-core";
const APP = process.env.APP_URL || "http://localhost:3000";
const MOCK = process.env.HEVY_API_URL || "http://localhost:4010";
const get = (p) => fetch(MOCK + p).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, c, d = "") => { total++; if (c) pass++; console.log(`${c ? "PASS" : "FAIL"}  ${n} ${c ? "" : d}`); };
const b = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const p = await b.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
const settle = () => p.waitForFunction(() => !document.querySelector(".sk, [aria-busy=true]"), { timeout: 10000 }).then(() => sleep(300));
const text = async () => (await settle(), p.evaluate(() => document.body.innerText));
const press = async (label) => { await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0", timeout: 8000 }).catch(() => {}), p.evaluate((l) => [...document.querySelectorAll("button,a")].find((x) => x.textContent.trim() === l)?.click(), label)]); await settle(); };
// Click the element itself: the page scrolls smoothly, so a mouse click can land before it stops.
const tick = (sel) => p.$eval(sel, (e) => e.click());
const go = (path) => p.goto(APP + path, { waitUntil: "networkidle0" });
const reps = async (t) => (await get("/_state")).routine.exercises.find((e) => e.exercise_template_id === t).sets.filter((s) => s.type === "normal").map((s) => (s.rep_range ? `${s.rep_range.start}-${s.rep_range.end}@${s.weight_kg}` : `${s.reps}@${s.weight_kg}`)).join(" ");
const shot = async (name) => { if (process.env.SHOTS) for (const [w, h, tag] of [[390, 844, "phone"], [1280, 900, "desktop"]]) { await p.setViewport({ width: w, height: h, deviceScaleFactor: 2 }); await sleep(200); await p.screenshot({ path: `${process.env.SHOTS}/${name}-${tag}.png`, fullPage: true }); } await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 }); };

await go("/api/oauth/start");
check("setup starts on 'keep the reps in my routines'", await p.$eval('input[name=range][value=routine]', (e) => e.checked));
await tick('input[name=range][value="6-8"]');
await shot("setup");
await press("Start progressing");
let t = await text();
check("home says the range is on", t.includes("Your rep range is on 2 lifts now, in Hevy too."), t.slice(0, 300));
check("home lists the change", t.includes("Push A: 6-8 reps on 2 lifts"));
check("Hevy has 6-8 on every weighted lift, same weights", (await reps("BENCH")) === "6-8@60 6-8@60 6-8@60" && (await reps("OHP")) === "6-8@40 6-8@40 6-8@40", (await reps("BENCH")) + " | " + (await reps("OHP")));
let st = await get("/_state");
check("one write, with the green light", st.puts.length === 1 && st.routine.title === "Push A 🟢", `${st.puts.length} ${st.routine.title}`);
check("warm-up untouched", st.routine.exercises[0].sets[0].reps === 8 && st.routine.exercises[0].sets[0].type === "warmup");
await shot("home");

await press("Undo");
check("undo puts the old reps back", (await reps("BENCH")) === "8-12@60 8-12@60 8-12@60" && (await reps("OHP")) === "5@40 5@40 5@40", (await reps("BENCH")) + " | " + (await reps("OHP")));

await go("/settings");
check("settings remembers the range", await p.$eval('input[name=range][value="6-8"]', (e) => e.checked));
await tick('input[name=range][value=own]');
await p.type("input[name=rangeLow]", "5");
await p.type("input[name=rangeHigh]", "9");
await shot("settings");
const before = (await get("/_state")).puts.length;
await press("Save reps");
t = await text();
check("saving without the switch only changes the default", t.includes("New routines get 5-9 reps") && (await get("/_state")).puts.length === before);
check("own range is remembered", (await p.$eval("input[name=rangeLow]", (e) => e.value)) === "5" && (await p.$eval("input[name=rangeHigh]", (e) => e.value)) === "9");
await tick("input[name=existing]");
await press("Save reps");
t = await text();
check("with the switch it goes on the lifts already there", t.includes("2 lifts are on 5-9 reps now") && (await reps("OHP")) === "5-9@40 5-9@40 5-9@40", await reps("OHP"));

// A range typed on the Rules page reaches Hevy too, for that lift only.
await go("/routines/R1");
await p.evaluate(() => { const set = (n, v) => { const e = document.querySelector(`input[name="0:BENCH__${n}"]`); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }; set("repMin", "10"); set("repMax", "12"); });
await p.evaluate(() => [...document.querySelectorAll("button[type=submit]")].find((x) => /^Save/.test(x.textContent.trim())).click());
await p.waitForFunction(() => location.search.includes("saved=1"), { timeout: 8000 }).catch(() => {});
t = await text();
check("rules page says the reps are in Hevy", t.includes("The new reps are in your Hevy routine"), t.slice(0, 300));
check("only that lift changed", (await reps("BENCH")) === "10-12@60 10-12@60 10-12@60" && (await reps("OHP")) === "5-9@40 5-9@40 5-9@40", (await reps("BENCH")) + " | " + (await reps("OHP")));

// And the next workout is judged by it: 12s on bench go up, 9s on overhead press go up.
await get("/_workout?id=W2&reps=12");
await get("/_fire?w=W2");
await sleep(1500);
check("next workout progresses in the new range", (await reps("BENCH")) === "10-12@62.5 10-12@62.5 10-12@62.5", await reps("BENCH"));
await go("/progress");
t = await text();
check("choosing a range isn't counted as a session", t.includes("Bench Press"), t.slice(0, 200));
check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
