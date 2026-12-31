// Browser test of My lifts for someone who trains without routines.
// Start the mock and the app as in the README, then: node scripts/e2e-lifts.mjs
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
const settle = () => p.waitForFunction(() => !document.querySelector(".sk, [aria-busy=true]"), { timeout: 10000 }).then(() => sleep(400));
const text = async () => (await settle(), p.evaluate(() => document.body.innerText));
const press = async (label) => { await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0", timeout: 8000 }).catch(() => {}), p.evaluate((l) => [...document.querySelectorAll("button,a")].find((x) => x.textContent.trim() === l && x.offsetParent)?.click(), label)]); await settle(); };
const tick = (sel) => p.$eval(sel, (e) => e.click());
const go = (path) => p.goto(APP + path, { waitUntil: "networkidle0" });
const row = (name) => p.$$eval(".mylift summary", (els, n) => els.find((e) => e.textContent.includes(n))?.innerText.replace(/\s+/g, " ") ?? "", name);
const shot = async (name) => { if (process.env.SHOTS) for (const [w, h, tag] of [[390, 844, "phone"], [1280, 900, "desktop"]]) { await p.setViewport({ width: w, height: h, deviceScaleFactor: 2 }); await sleep(300); await p.screenshot({ path: `${process.env.SHOTS}/${name}-${tag}.png` }); } await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 }); };

await go("/api/oauth/start");
let t = await text();
check("setup says routines are optional", t.includes("My lifts shows your next target for every exercise you log"));
await tick("input[name=routine]"); // untick the only routine
await press("Start progressing");
t = await text();
check("no routines: lands on My lifts", p.url().includes("/lifts?welcome=1"), p.url());
check("targets are there straight away, from past workouts", (await row("Bench Press")).includes("62.5 kg") && (await row("Bench Press")).includes("+2.5 kg"), await row("Bench Press"));
check("a lift short of the top stays put", (await row("Overhead Press")).includes("40 kg"), await row("Overhead Press"));
check("says how to get weights typed in", t.includes("Want the weights typed in for you?"));
check("Hevy wasn't touched", (await get("/_state")).puts.length === 0);

await go("/dashboard");
check("Home sends them to My lifts too", p.url().endsWith("/lifts"), p.url());

await get("/_free?id=F1&sets=BENCH:40x10,62.5x12,62.5x12,62.5x12;PULLUP:0x8,0x7;PUSHDOWN:25x15,25x15");
await go("/lifts");
await p.waitForFunction(() => document.body.innerText.includes("Pull Up"), { timeout: 8000 }).catch(() => {});
check("a workout made up on the day moves the target", (await row("Bench Press")).includes("65 kg"), await row("Bench Press"));
check("bodyweight gets something to beat, not a weight", (await row("Pull Up")).includes("Try to beat 8, 7"), await row("Pull Up"));
check("still nothing written to Hevy", (await get("/_state")).puts.length === 0);
await p.$$eval(".mylift", (els) => (els[0].open = true));
await settle();
t = await text();
check("opening a lift shows why, the plates and the last sessions", t.includes("Load 20 + 2.5 a side") && t.includes("10 at 40 kg, then 12, 12, 12 at 62.5 kg") && t.includes("the range you've been training in"), t.slice(0, 900));
await shot("lifts");

// A range for this lift only.
await p.$eval(".mylift[open] input[name=rangeLow]", (e) => (e.value = "12"));
await p.$eval(".mylift[open] input[name=rangeHigh]", (e) => (e.value = "15"));
await press("Save reps");
check("one lift can have its own range", (await row("Bench Press")).includes("12-15") && (await row("Bench Press")).includes("62.5 kg") && (await row("Overhead Press")).includes("4-6"), (await row("Bench Press")) + " | " + (await row("Overhead Press")));
await p.$$eval(".mylift", (els) => (els.find((e) => e.textContent.includes("Bench Press")).open = true));
await press("Go back to my usual range");
check("and go back", (await row("Bench Press")).includes("8-12"), await row("Bench Press"));

// Picking a range in Settings covers every lift without its own.
await go("/settings");
await tick('input[name=range][value="6-8"]');
await press("Save reps");
await go("/lifts");
check("the range from Settings applies here too", (await row("Bench Press")).includes("6-8") && (await row("Overhead Press")).includes("6-8"), await row("Overhead Press"));

// Then they start using a routine: its lift shows the routine's target.
await go("/setup");
await tick("input[name=routine]");
await tick("input[name=range][value=routine]");
await press("Save");
await get("/_workout?id=W5&reps=12&missed=1");
await go("/lifts");
await p.waitForFunction(() => document.body.innerText.includes("Ready in Push A"), { timeout: 8000 }).catch(() => {});
check("a lift done from a routine says it's ready there", (await row("Bench Press")).includes("Ready in Push A") && (await row("Bench Press")).includes("62.5 kg"), await row("Bench Press"));
check("the data export includes the log", (await p.evaluate(() => fetch("/api/export").then((r) => r.json()))).lifts.workouts.length === 3);
check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
