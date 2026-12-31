// Browser test of talking to NextSet from Hevy, the stuck-lift choices, settings and data download.
// Needs a fresh mock and app, like e2e.mjs.
import puppeteer from "puppeteer-core";
const APP = "http://localhost:3000", MOCK = "http://localhost:4010";
const get = (p) => fetch(MOCK + p).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, c, d = "") => { total++; if (c) pass++; console.log(`${c ? "PASS" : "FAIL"}  ${n} ${c ? "" : d}`); };
const b = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const p = await b.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.setViewport({ width: 420, height: 900 });
const settle = () => p.waitForFunction(() => !document.querySelector(".sk, [aria-busy=true]"), { timeout: 10000 }).then(() => sleep(250));
const text = async () => (await settle(), p.evaluate(() => document.body.innerText));
const open = async (path) => { await p.goto(APP + path, { waitUntil: "networkidle0" }); return text(); };
const press = async (label) => { await p.evaluate((l) => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === l).click(), label); await p.waitForNetworkIdle({ idleTime: 700 }).catch(() => {}); await p.waitForFunction(() => !document.querySelector(".sk, [aria-busy=true]"), { timeout: 8000 }).catch(() => {}); await sleep(200); return text(); };
const bench = async () => (await get("/_state")).routine.exercises[0];
const kg = async () => (await bench()).sets.filter((s) => s.type === "normal").map((s) => s.weight_kg).join("/");
const said = async () => (await bench()).pinned_notes.at(-1).content;
const log = async (id, reps, note) => { await get(`/_workout?id=${id}&reps=${reps}${note ? `&note=${encodeURIComponent(note)}` : ""}`); await get(`/_fire?w=${id}`); await sleep(1300); };

await open("/api/oauth/start");
await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0" }), p.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Start progressing").click())]);

await log("R1a", 12, "shoulder hurt a bit");
check("“hurt” holds a weight that was earned", (await kg()) === "60/60/60", (await kg()) + " " + (await said()));
check("and the note says so", /^NextSet: .*(hurt|pain)/i.test(await said()), await said());
await log("R2a", 12);
check("the next session without a message goes up as normal", (await kg()) === "62.5/62.5/62.5", (await kg()) + " " + (await said()));
check("plates to load are in the note", (await said()).includes("Load 20 + 1.25 a side."), await said());
await log("R3a", 9, "too heavy");
check("“too heavy” takes a step off", (await kg()) === "60/60/60", (await kg()) + " " + (await said()));
check("the lifter's own standing note stays", (await bench()).pinned_notes[0].content === "Elbows tucked");

for (const id of ["S1", "S2", "S3", "S4"]) await log(id, 9);
check("the Hevy note offers a way out", (await said()).includes("type “deload” here"), await said());
let t = await open("/dashboard");
check("home offers choices when a lift is stuck", t.includes("Bench Press is stuck at 60 kg") && t.includes("Drop back and build up") && t.includes("Use a wider rep range"), t.slice(0, 500));
t = await press("Use a wider rep range");
check("the wider range is written into Hevy", (await bench()).sets.filter((s) => s.type === "normal").every((s) => s.rep_range.start === 8 && s.rep_range.end === 15), JSON.stringify((await bench()).sets[1]));
check("the question goes away", !t.includes("Bench Press is stuck"));
await press("Undo");
check("undo puts the old range back", (await bench()).sets.filter((s) => s.type === "normal").every((s) => s.rep_range.end === 12), JSON.stringify((await bench()).sets[1]));

t = await open("/settings");
check("settings list what you can type", t.includes("too heavy") && t.includes("slept badly"));
await p.click('input[name="plates"]');
t = await press("Save settings");
check("settings say they saved", t.includes("Saved."), t.slice(0, 200));
await log("P1", 12);
check("plates can be turned off", (await kg()) === "62.5/62.5/62.5" && !(await said()).includes("Load"), await said());
await open("/settings");
await p.click('input[name="askFirst"]');
await press("Save settings");
await log("P2", 12);
check("ask first: Hevy isn't touched", (await kg()) === "62.5/62.5/62.5", await kg());
t = await open("/dashboard");
check("home says a change needs an OK", t.includes("One change needs your OK"), t.slice(0, 200));
t = await press("Approve and update Hevy");
check("approve writes it", (await kg()) === "65/65/65" && t.includes("Your next workout is ready"), (await kg()) + " " + t.slice(0, 300).replace(/\n/g, " | "));

// Signing in again (a new phone, an expired session) must not put settings back to how they started.
await open("/settings");
await p.click('input[name="comeback"]');
await press("Save settings");
await open("/api/oauth/start");
await open("/settings");
check("signing in again keeps your settings", await p.evaluate(() => !document.querySelector('input[name="comeback"]').checked && !document.querySelector('input[name="plates"]').checked && document.querySelector('input[name="askFirst"]').checked));

const data = await p.evaluate(() => fetch("/api/export").then((r) => r.text()));
check("download has the history and no keys", JSON.parse(data).history.length > 5 && !/token|tok\d|ref\d/i.test(data), data.slice(0, 300));
const out = await fetch(APP + "/api/export", { redirect: "manual" });
check("download needs sign-in", out.status >= 300 && out.status < 400, String(out.status));

await open("/settings");
await p.click('input[name="confirm"]');
await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0" }), p.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Delete all my data").click())]);
check("delete everything works", p.url().includes("deleted=1"), p.url());
check("no page errors", !errors.length, errors.join(" | "));
console.log(`${pass}/${total} passed`);
await b.close();
