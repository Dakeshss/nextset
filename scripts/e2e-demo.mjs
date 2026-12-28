// Browser test of the public demo and the moving parts of the landing page. Needs the app on :3000.
import puppeteer from "puppeteer-core";
const APP = "http://localhost:3000";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, c, d = "") => { total++; if (c) pass++; console.log(`${c ? "PASS" : "FAIL"}  ${n} ${c ? "" : d}`); };
const b = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const p = await b.newPage();
const errors = [], calls = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
p.on("request", (r) => r.method() !== "GET" && calls.push(r.url()));
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const text = () => p.evaluate(() => document.body.innerText);
const press = async (l) => { await p.evaluate((l) => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === l).click(), l); await sleep(150); return text(); };
const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

await p.goto(APP + "/demo", { waitUntil: "networkidle0" });
let t = await text();
check("demo opens on Home without an account", t.includes("Your next workout is ready") && t.includes("Push A"));
check("demo fits a phone", await fits());
t = await press("Drop back and build up");
check("a stuck lift can be dropped back", !t.includes("is stuck") && t.includes("dropped back to build up"), t.slice(0, 600));
const seen = [];
for (let i = 0; i < 9; i++) { t = await press("Finish the next workout"); seen.push(/(\w+ A) saved\./.exec(t)?.[1]); }
check("finishing workouts goes round the routines", new Set(seen).size === 3 && seen.every(Boolean), seen.join());
const weights = () => p.$$eval(".lift-to b, .mini b", (e) => e.map((x) => x.textContent.trim()).join());
const before = await weights();
await press("Undo");
check("undo works in the demo", (await weights()) !== before || t.includes("same weight"), before);
t = await press("Progress");
check("demo progress shows both sides", t.includes("Left and right") && t.includes("beat the last one"));
check("progress fits a phone", await fits());
check("demo sends nothing anywhere", !calls.length, calls.join());

await p.goto(APP + "/", { waitUntil: "networkidle0" });
const story = await p.evaluate(() => { const r = document.querySelector(".story").getBoundingClientRect(); return [r.top + scrollY, r.height - innerHeight]; });
const at = async (f) => { await p.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), story[0] + story[1] * f); await sleep(900); return p.$eval(".story-steps .on h2", (e) => e.textContent); };
check("story starts with training", (await at(0.1)) === "Train like you always do");
check("then the plate fills", (await at(0.6)) === "NextSet does the thinking");
check("and ends in Hevy with the new weight", (await at(1)) === "It's waiting in Hevy" && (await p.$$eval(".phone-set b.on", (e) => e.length)) === 3);
await p.evaluate(() => [...document.querySelectorAll(".talk-chip")].find((x) => x.textContent === "shoulder hurt a bit").click());
await sleep(900);
check("replies: hurt holds 60", (await p.$eval(".talk .note", (e) => e.textContent)).includes("60 kg"));
await p.type(".talk-own input", "what a day");
check("replies: other notes are left alone", (await p.$eval(".talk-help", (e) => e.textContent)).includes("doesn't react"));

const calm = await b.newPage();
await calm.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
await calm.setViewport({ width: 390, height: 844 });
await calm.goto(APP + "/", { waitUntil: "networkidle0" });
check("reduced motion: the story is a still page", await calm.$eval(".story", (e) => e.classList.contains("still") && e.getBoundingClientRect().height < 2000));
check("reduced motion: all three steps are readable", (await calm.$$eval(".story-steps li", (e) => e.map((x) => getComputedStyle(x).opacity).join())) === "1,1,1");
await calm.screenshot({ path: "/tmp/e2e/calm.png" });
check("no page errors", !errors.length, errors.join(" | "));
console.log(`${pass}/${total} passed`);
await b.close();
