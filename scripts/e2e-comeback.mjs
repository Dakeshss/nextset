// Browser test of comeback mode: the last workout was 20 days ago.
// Start the mock with MOCK_DAYS_AGO=20 and the app with NEXTSET_SYNC_EVERY_MS=0, then: node scripts/e2e-comeback.mjs
import puppeteer from "puppeteer-core";
const APP = process.env.APP_URL || "http://localhost:3000";
const MOCK = process.env.HEVY_API_URL || "http://localhost:4010";
const get = (p) => fetch(MOCK + p).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, c, d = "") => { total++; if (c) pass++; console.log(`${c ? "PASS" : "FAIL"}  ${n} ${c ? "" : d}`); };
const b = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 1000, deviceScaleFactor: 1.5 });
const settle = () => p.waitForFunction(() => !document.querySelector(".sk, [aria-busy=true]"), { timeout: 10000 }).then(() => sleep(250));
const text = async () => (await settle(), p.evaluate(() => document.body.innerText));
const press = async (label) => { await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), p.evaluate((l) => [...document.querySelectorAll("button,a")].find((x) => x.textContent.trim() === l)?.click(), label)]); await settle(); };
const kg = async (t) => (await get("/_state")).routine.exercises.find((e) => e.exercise_template_id === t).sets.filter((s) => s.type === "normal").map((s) => s.weight_kg).join("/");

await p.goto(APP + "/api/oauth/start", { waitUntil: "networkidle0" });
await press("Start progressing");
await p.goto(APP + "/dashboard", { waitUntil: "networkidle0" });
check("a routine NextSet hasn't seen trained is left alone", (await kg("BENCH")) === "60/60/60", await kg("BENCH"));

// A session from 20 days ago arrives, then the lifter opens NextSet before going back.
await get("/_fire?w=W1");
await sleep(1200);
check("the session itself is processed as normal", (await kg("BENCH")) === "62.5/62.5/62.5", await kg("BENCH"));
await p.goto(APP + "/dashboard?again=1", { waitUntil: "networkidle0" });
if (!(await text()).includes("Easing you back in")) { await press("Sync now"); }
let t = await text();
check("dashboard shows the comeback", t.includes("Easing you back in after 20 days"), t.slice(0, 400));
check("weights are lighter in Hevy", (await kg("BENCH")) === "60/60/60" && (await kg("OHP")) === "37.5/37.5/37.5", (await kg("BENCH")) + " " + (await kg("OHP")));
const notes = (await get("/_state")).routine.exercises[0].pinned_notes.map((n) => n.content);
check("note in Hevy says why, and the lifter's note stays", notes[0] === "Elbows tucked" && /^NextSet: 20 days since your last workout/.test(notes[1]) && notes.length === 2, JSON.stringify(notes));
check("sets counter counts what was written", /\b[1-9]\d* sets updated for you/i.test(t), t.slice(0, 300));
if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
const puts = (await get("/_state")).puts.length;
await press("Sync now");
check("syncing again doesn't lower them twice", (await get("/_state")).puts.length === puts);
await p.goto(APP + "/progress", { waitUntil: "networkidle0" });
t = await text();
check("Progress counts one session, not two", /hit \d of 1/.test(t) && t.includes("Eased back"), t.slice(0, 500));
await p.goto(APP + "/dashboard", { waitUntil: "networkidle0" });
await press("Undo");
check("undo puts the weights back", (await kg("BENCH")) === "62.5/62.5/62.5" && (await kg("OHP")) === "40/40/40", (await kg("BENCH")) + " " + (await kg("OHP")));
await press("Sync now");
check("and it isn't tried again for this break", (await kg("BENCH")) === "62.5/62.5/62.5");
check("no Redo button on a comeback", !(await text()).includes("Redo with current rules") );
await p.goto(APP + "/settings", { waitUntil: "networkidle0" });
await p.evaluate(() => { const c = document.querySelector('input[name="comeback"]'); if (c.checked) c.click(); c.form.requestSubmit(); });
await sleep(800);
await p.reload({ waitUntil: "networkidle0" });
check("the setting can be turned off", (await p.$eval('input[name="comeback"]', (e) => e.checked)) === false);
console.log(`${pass}/${total} passed`);
await b.close();
