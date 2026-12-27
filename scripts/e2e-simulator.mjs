// Browser test of the landing-page simulator. Needs the app on :3101 and puppeteer-core.
import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900 });
await p.goto("http://localhost:3101/", { waitUntil: "networkidle0" });
const click = (sel) => p.$$eval(sel.css, (els, t) => els.find((e) => e.getAttribute("aria-label") === t || e.textContent.trim() === t)?.click(), sel.t);
const note = () => p.$eval(".sim .note", (e) => e.textContent);
const weights = () => p.$$eval(".sim-phone tbody tr td:nth-child(2) b", (e) => e.map((x) => x.textContent).join("/"));
const ok = (n, c, d = "") => console.log(`${c ? "PASS" : "FAIL"}  ${n} ${d}`);
await click({ css: "button", t: "More reps on set 2" });
await click({ css: "button", t: "More reps on set 3" });
await click({ css: "button", t: "More reps on set 3" });
await click({ css: "button", t: "Save workout" });
ok("bench 12,12,12 -> 62.5, warm-up follows to 42.5", (await weights()) === "42.5/62.5/62.5/62.5", await weights());
ok("note explains", /Next: 62.5 kg/.test(await note()), await note());
ok("strike-through shows old weights (warm-up too)", (await p.$$(".sim-phone .was")).length === 4);
ok("session counter moves on", /session 2/.test(await p.$eval(".sim-step", (e) => e.textContent)));
await click({ css: "button", t: "Save workout" }); // 12,12,12 again at 62.5 -> 65
ok("second session goes up again", (await weights()).endsWith("65"), await weights());
await click({ css: "button[role=tab]", t: "Squat" });
for (let i = 0; i < 5; i++) await click({ css: "button", t: "Fewer reps on set 5" });
for (let i = 0; i < 3; i++) await click({ css: "button", t: "Save workout" });
ok("squat: three misses -> deload to 90", (await weights()).startsWith("90"), await weights() + " | " + (await note()));
await p.type('input[aria-label="Reps on set 1"]', "x");
ok("typing junk stays a number", /^\d+$/.test(await p.$eval('input[aria-label="Reps on set 1"]', (e) => e.value)));
await b.close();
