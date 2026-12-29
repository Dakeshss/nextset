// On Netlify, hands the ready-made pages to the CDN as plain files. Without this, the first
// visitor in each region waits about 3 seconds while a server starts up just to pass on a page
// that was already built. Runs after `next build`; does nothing on your own machine.
import { copyFileSync, existsSync, readFileSync } from "node:fs";

if (process.env.NETLIFY || process.argv.includes("--force")) {
  const built = ".next/server/app/";
  const files = { "index.html": "index.html", "demo.html": "demo.html", "privacy.html": "privacy.html", "manifest.webmanifest.body": "manifest.webmanifest" };
  for (const [from, to] of Object.entries(files)) {
    if (!existsSync(built + from)) throw new Error(`static-pages: ${from} wasn't built ahead of time. Something on that page now needs a server.`);
    if (from.endsWith(".html") && !readFileSync(built + from, "utf8").includes("</html>")) throw new Error(`static-pages: ${from} is incomplete`);
    copyFileSync(built + from, `public/${to}`);
  }
  console.log("static-pages:", Object.values(files).join(", "));
}
