# NextSet

**Never work out what to lift next.** Save a workout in Hevy, and NextSet writes your next session's weights and reps into that same routine, with a note saying why.

**[Try it now, no login](https://nextset-hevy.netlify.app/#try)** · **[Six weeks of example progress](https://nextset-hevy.netlify.app/demo)** · **[Every rule, worked through](docs/rules.md)**

<p align="center">
  <img src="docs/screenshots/demo.gif" width="420" alt="Logging a bench press session, then seeing the routine move from 60 to 62.5 kg with a note explaining why">
</p>
<p align="center"><sub>The simulator on the landing page. It runs the same rules engine as the live app.</sub></p>

Entered in the **Utility** category of [Hevy Labs 2026](https://www.hevyapp.com/labs/). Free, and no Hevy Pro needed.

## The difference in one table

Most progression tools tell you what to lift. You still have to put it into Hevy.

| | Doing it by hand | An app that suggests | **NextSet** |
| --- | --- | --- | --- |
| **Where your next target is** | In your head | In another app | **Already in your Hevy routine** |
| **What you do after a workout** | Work it out, edit every set | Read the advice, edit every set | **Nothing** |
| **Warm-ups, deloads, left and right** | You edit them | You edit them | **Already edited** |
| **If you disagree** | Edit it back | Ignore it | **Undo in one tap, or approve changes first** |

## Six reasons to pick NextSet

**1. It helps your weaker side catch up.** Hevy has no left/right split. Add an exercise twice and NextSet treats the copies as left and right: each side progresses on its own reps, the stronger side waits for the weaker one, and you can watch the gap close session by session. [Tests](tests/sides.test.ts)

**2. It finishes the job inside Hevy.** There's no second app to open at the gym. Managed routines show 🟢 in your Hevy routine list, or 🟡 when a change is waiting for your OK. The dashboard counts the sets it has updated for you.

**3. It runs *your* program.** Double progression, linear, RPE, top set + back-offs, GZCLP or hold, chosen per exercise. Keep your PPL, GZCLP or coach's plan. [Every rule, session by session](docs/rules.md)

**4. It only asks for weights your gym has.** Enter a machine's pins and it moves from 52 to 59 kg, not to a 54.5 kg that doesn't exist. It also learns from the weights you log, and warm-ups scale with your working sets.

**5. It knows life happens.** After two weeks away, your weights drop a little before your first session back, then climb in bigger steps to where you were. On double progression and linear, one session far below your last at the same weight counts as an off day, not a miss. Repeated misses trigger a deload. [How comebacks work](docs/rules.md#coming-back-after-time-off)

**6. It's careful with your routines.** Preview before anything is written, undo afterwards, or approve every change first. Your notes, supersets, rest times and folders stay as they are. A guard refuses jumps that look like a typo, and an interrupted run never raises a weight twice. [Tests](tests/process.test.ts)

## See it

| Every change explained, with Undo | Left vs right, and every session |
| --- | --- |
| ![Changes feed showing bench press going from 60 to 62.5 kg](docs/screenshots/2-changes-feed.png) | ![Progress page with the left and right gap and target weight charts](docs/screenshots/4-progress.png) |

| Preview before anything is written | Try it on the landing page |
| --- | --- |
| ![Rules page previewing the next session](docs/screenshots/3-rules.png) | ![Landing page with the simulator](docs/screenshots/1-landing.png) |

<sub>Screenshots use example data.</sub>

## Test it in two minutes

1. **Without an account:** use the [simulator](https://nextset-hevy.netlify.app/#try). Hit 12, 12, 12 and watch the weight go up, keep missing and watch it deload, or take 4 weeks off and come back. Then open the [example Progress page](https://nextset-hevy.netlify.app/demo).
2. **With Hevy:** [connect](https://nextset-hevy.netlify.app/), tick a routine, then save a workout started from it. Open the routine again in Hevy: the new weights and the `NextSet:` note are there.
3. **Left and right:** put the same exercise in a routine twice and log different reps on each.

## The rules

| Rule | Adds weight when | Backs off when |
| --- | --- | --- |
| Double progression | every set hits the top of the rep range | 2 sessions below the range: −10% |
| Linear | every set hits target reps | 3 misses in a row: −10% |
| RPE target | top RPE ≥ 1 under target | top RPE ≥ 1 over target |
| Top set + back-offs | top set hits target reps | back-offs follow at a set % |
| GZCLP | the stage passes | the stage fails: next stage; after the last stage, reset at 85% |
| Hold | never | never |

Double progression defaults to 8-12 reps. Weights round to 2.5 kg or 5 lb on barbells and 2 kg on dumbbells, all adjustable, in kg or lb.

## How it works

1. **Connect** with Hevy OAuth. Scopes: `read-workout`, `modify-routine`, `read-exercise`.
2. **Pick routines.** A rule is guessed for each exercise: a rep range becomes double progression, fixed reps become linear, and timed or bodyweight exercises are held.
3. **Save a workout.** Hevy POSTs `workout.created` to `/api/webhook`. NextSet checks the signature, answers straight away and does the work in the background.
4. **The routine is updated.** The rules engine ([`lib/rules/engine.ts`](lib/rules/engine.ts), pure functions, no AI) works out the next session. NextSet saves a snapshot for undo, then writes the routine.

If a webhook doesn't arrive, opening the dashboard or the hourly check picks the workout up. Routines you edit in Hevy are re-read on each visit, and every exercise keeps its rule and progress even if you move it.

## Engineering

- **120 unit tests**: every rule in kg and lb, crashes before and after the Hevy write, duplicate webhooks, token refresh races, undo, redo, and left/right pairs.
- **29 browser checks** ([`scripts/e2e.mjs`](scripts/e2e.mjs)) that run the whole flow against a mock Hevy, plus 10 for the simulator and 12 for coming back after a break.
- **Fast pages:** 300 saved workouts load in 2 storage requests instead of 601 ([`bench/latency.ts`](bench/latency.ts), simulated latency).
- **Secure:** tokens encrypted with AES-256-GCM, signed webhooks, sessions that expire and can be revoked on every device.
- **Stack:** Next.js 15 on Netlify, with Netlify Blobs for storage and one scheduled function. No database to set up.

```bash
npm install
npm test
npm run build
```

### Run the whole flow locally, no Hevy account needed

`scripts/mock-hevy.mjs` stands in for Hevy's OAuth and API:

```bash
export NEXTSET_MEMORY_KV=1 NEXTSET_SYNC_EVERY_MS=0 HEVY_CLIENT_ID=test HEVY_CLIENT_SECRET=test-secret SESSION_SECRET=$(openssl rand -hex 32) \
  APP_URL=http://localhost:3000 HEVY_API_URL=http://localhost:4010 \
  HEVY_TOKEN_URL=http://localhost:4010/api/token HEVY_AUTHORIZE_URL=http://localhost:4010/oauth/authorize
npm run build
node scripts/mock-hevy.mjs &
npm start
# open http://localhost:3000, connect, pick "Push A", then save a workout:
curl "http://localhost:4010/_fire?w=W1"
# or, on a freshly started mock and app, run the browser checks:
npm i --no-save puppeteer-core && node scripts/e2e.mjs
```

## Deploy your own

1. Create an OAuth app at [developers.hevy.com/apps](https://developers.hevy.com/apps):
   - Redirect URI: `https://YOUR-SITE/api/oauth/callback`
   - Webhook URL: `https://YOUR-SITE/api/webhook`
   - Scopes: `read-workout`, `modify-routine`, `read-exercise`
2. On Netlify, import this repo and set the environment variables `HEVY_CLIENT_ID` and `HEVY_CLIENT_SECRET`. `SESSION_SECRET` is optional; without it a key is derived from the client secret.
3. Deploy. Netlify Blobs and the hourly sync work automatically.

## Privacy

NextSet stores your Hevy user ID, username and profile picture link, encrypted tokens, your settings, and a history of its changes with the sets behind them and routine snapshots for undo. It never sells or shares your data and never uses it to train AI. "Delete all my data" removes everything immediately. [Full privacy page](https://nextset-hevy.netlify.app/privacy)

## Licence

MIT. NextSet is an independent project built on the Hevy API and is not made or endorsed by Hevy.
