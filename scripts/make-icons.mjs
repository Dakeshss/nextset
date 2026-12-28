// Draws the app icons and the picture shown when someone shares the link.
// Run: node scripts/make-icons.mjs   (needs Chrome, same as the browser tests)
import { readFileSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";

const font = readFileSync("node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2").toString("base64");
const css = `@font-face{font-family:A;src:url(data:font/woff2;base64,${font});font-weight:100 900;font-stretch:62% 125%}*{margin:0;box-sizing:border-box}body{font-family:A;background:transparent}`;
const mark = (ring = 1) => `<circle cx="32" cy="32" r="32" fill="#63e58b"/><circle cx="32" cy="32" r="25.5" fill="none" stroke="#06200f" stroke-opacity="${0.28 * ring}" stroke-width="2.5"/><path d="M32 14.5 46.5 31H38v18H26V31h-8.500Z" fill="#06200f"/>`;
const icon = (size, bg, scale) => `<style>${css}</style><div style="width:${size}px;height:${size}px;background:${bg};display:grid;place-items:center"><svg viewBox="0 0 64 64" width="${size * scale}">${mark()}</svg></div>`;

const pt = (r, d) => `${100 + r * Math.cos(((d - 90) * Math.PI) / 180)} ${100 + r * Math.sin(((d - 90) * Math.PI) / 180)}`;
const arc = (r, a, b) => `M${pt(r, a)} A${r} ${r} 0 0 1 ${pt(r, b)}`;
const og = `<style>${css}
.o{width:1200px;height:630px;background:#000000;color:#f4f6f5;position:relative;overflow:hidden;padding:64px 70px}
.l{display:flex;align-items:center;gap:18px;font-weight:780;font-stretch:120%;font-size:38px;letter-spacing:-.02em}
h1{font-size:92px;font-stretch:122%;font-weight:780;letter-spacing:-.045em;line-height:.98;margin-top:62px;width:700px}
p{position:absolute;left:70px;bottom:60px;font-size:32px;color:#a0a8a3;font-weight:500}
.p{position:absolute;right:-70px;top:35px;width:560px}
</style><div class="o"><div class="l"><svg viewBox="0 0 64 64" width="56">${mark()}</svg>NextSet</div><h1>Never work out what to lift next.</h1><p>Your next weights, already in Hevy.</p>
<svg class="p" viewBox="0 0 200 200"><circle cx="100" cy="100" r="80" fill="#1f8f50"/><circle cx="100" cy="100" r="76" fill="none" stroke="#000" stroke-opacity=".2" stroke-width="1.6"/><circle cx="100" cy="100" r="50" fill="none" stroke="#000" stroke-opacity=".2" stroke-width="1.6"/>
<path id="t" d="${arc(57.5, -88, 88)}" fill="none"/><path id="b" d="M${pt(68.5, 262)} A68.5 68.5 0 0 0 ${pt(68.5, 98)}" fill="none"/>
<g fill="#fff" fill-opacity=".92" font-family="A" font-weight="720" style="font-stretch:125%"><text font-size="15" letter-spacing=".9"><textPath href="#t" startOffset="50%" text-anchor="middle">NextSet</textPath></text><text font-size="11.5" font-weight="600"><textPath href="#b" startOffset="50%" text-anchor="middle">8 to 12 reps</textPath></text></g>
<circle cx="100" cy="100" r="46" fill="#000000"/>${[0, 1, 2].map((i) => `<path d="${arc(91, i * 120 + 4.5, (i + 1) * 120 - 4.5)}" fill="none" stroke="#63e58b" stroke-width="11"/>`).join("")}
<text x="100" y="106" text-anchor="middle" font-family="A" font-weight="760" font-size="31" letter-spacing="-1" fill="#f4f6f5">62.5</text><text x="100" y="125" text-anchor="middle" font-family="A" font-weight="600" font-size="12.5" fill="#a0a8a3">kg</text></svg></div>`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await browser.newPage();
const shoot = async (file, html, width, height, omitBackground = false) => {
  await page.setViewport({ width, height });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(`public/${file}`, await page.screenshot({ omitBackground }));
};
await shoot("icon-192.png", icon(192, "transparent", 1), 192, 192, true);
await shoot("icon-512.png", icon(512, "transparent", 1), 512, 512, true);
await shoot("icon-maskable.png", icon(512, "#000000", 0.66), 512, 512);
await shoot("apple-touch-icon.png", icon(180, "#000000", 0.74), 180, 180);
await shoot("og.png", og, 1200, 630);
await browser.close();
