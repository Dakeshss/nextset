// Browser test of the landing page: ready-made HTML, sign-in button, messages. Needs a fresh mock and app (see README).
import puppeteer from "puppeteer-core";
const APP="http://localhost:3000"; const b=await puppeteer.launch({executablePath:"/usr/bin/google-chrome",args:["--no-sandbox"]}); const p=await b.newPage();
const errs=[]; p.on("pageerror",e=>errs.push(e.message)); p.on("console",m=>m.type()==="error"&&!/ERR_|Failed to load resource/.test(m.text())&&errs.push(m.text()));
const reqs=[]; p.on("request",r=>{const u=new URL(r.url()); if(u.origin===APP&&!u.pathname.startsWith("/_next"))reqs.push(u.pathname)});
const t=()=>p.evaluate(()=>document.body.innerText); let n=0,ok=0; const c=(a,x,d="")=>{n++;if(x)ok++;console.log(x?"PASS":"FAIL",a,x?"":d)};
const btn=()=>p.$eval(".cta-row .btn.primary",e=>e.textContent.trim()+" "+e.getAttribute("href"));
await p.goto(APP+"/",{waitUntil:"networkidle0"}); c("signed out: Connect Hevy",(await btn())==="Connect Hevy /api/oauth/start",await btn()); c("asks who you are once, not once per button",reqs.filter(x=>x==="/api/me").length===1,reqs.join()); c("no notice",!(await p.$(".notice")));
c("no wasted dashboard/progress loads",!reqs.includes("/dashboard")&&!reqs.includes("/progress"),reqs.join());
for (const [q,m] of [["error=cancelled","You cancelled the connection."],["error=expired","Sign-in expired."],["error=<b>hi</b>","Could not finish connecting"],["error=constructor","Could not finish connecting"],["deleted=1","has been deleted"],["signin=1","Connect your Hevy account to continue."]]) { await p.goto(APP+"/?"+q,{waitUntil:"networkidle0"}); c("notice "+q,(await t()).includes(m)&&!(await t()).includes("hi</b>")); }
await p.goto(APP+"/dashboard",{waitUntil:"networkidle0"}); c("dashboard signed out goes home with a message",p.url().includes("signin=1")&&(await t()).includes("Connect your Hevy account"),p.url());
await p.goto(APP+"/",{waitUntil:"networkidle0"}); await Promise.all([p.waitForNavigation({waitUntil:"networkidle0"}),p.click(".cta-row .btn.primary")]); c("Connect button starts the Hevy sign-in and lands in setup",p.url().includes("/setup"),p.url());
await p.goto(APP+"/",{waitUntil:"networkidle0"}); c("signed in: Open NextSet",(await btn())==="Open NextSet /dashboard",await btn());
// A weight stack photo, read in the browser. The photo must never be sent anywhere.
const sent=[]; p.on("request",r=>r.method()!=="GET"&&sent.push(r.method()+" "+r.url()));
const busy=()=>document.querySelector(".stackdemo .stack-row .btn").textContent.startsWith("Reading");
await (await p.$(".stackdemo input[type=file]")).uploadFile(new URL("../tests/fixtures/weight-stack.jpg",import.meta.url).pathname);
await p.waitForFunction(busy,{timeout:5000}).catch(()=>{}); await p.waitForFunction(()=>!document.querySelector(".stackdemo .stack-row .btn").textContent.startsWith("Reading"),{timeout:90000});
const stack=await p.$$eval(".stack-found li:not(.unit)",e=>e.map(x=>parseFloat(x.textContent)).filter(x=>x)); const want=Array.from({length:20},(_,i)=>5+i*5);
c("weight stack photo is read",stack.join()===want.join(),stack.join());
await p.evaluate(()=>[...document.querySelectorAll(".stack-found .btn")].find(x=>x.textContent==="Use these").click());
const filled=await p.$eval(".stackdemo .stack-row input[type=text]",e=>e.value); c("Use these fills the box in",filled.replace(/\s/g,"")===want.join(),filled);
c("the photo stays on the phone",!sent.length,sent.join());
const h=await fetch(APP+"/"); console.log("cache:",h.headers.get("cache-control"),"| html has headline:",(await h.text()).includes("Never work out"));
const me=await fetch(APP+"/api/me"); c("api/me gives nothing away",(await me.text())==='{"signedIn":false}'&&/no-store/.test(me.headers.get("cache-control")));
c("no page errors",!errs.length,errs.join(" | ")); console.log(ok+"/"+n); await b.close();
