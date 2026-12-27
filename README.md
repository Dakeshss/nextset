# NextSet

**Automatic progressive overload for the Hevy routines you already run.**

Save a workout in Hevy. Within seconds NextSet writes your next session's weights and reps into that routine, using the progression rule you chose for each exercise. Every change comes with a one-line reason in the exercise note, and you can undo it in one tap.

Built for [Hevy Labs 2026](https://www.hevyapp.com/labs/), entered in the **Utility** category.

![Landing page](docs/screenshots/1-landing.png)

## Why

Long-time Hevy users keep asking for the same thing: progression on *their own* program. Hevy Trainer progresses plans it generates, but if you run PPL, GZCLP, 5/3/1 or a coach's plan, you still edit every weight by hand after each session. NextSet does that editing for you, inside Hevy, with no new logging app.

## What it does

- **Hands-off:** runs on Hevy's workout webhook, so you never need to open NextSet after setup.
- **Six rules:** double progression, linear, RPE target, top set + back-offs, GZCLP (T1/T2), and hold. See [every rule worked through session by session](docs/rules.md), generated from the real engine. A "Switch all" button moves every weighted lift to double progression with the standard 8-12 range in one go.
- **Real plates:** rounds to 2.5 kg or 5 lb on barbells, 2 kg dumbbells, and 5 kg jumps for lower-body barbell lifts. Everything is adjustable, in kg or lb.
- **Green light in Hevy:** every routine NextSet manages gets a 🟢 at the end of its name in your Hevy routine list, so you can see it's on without leaving the app. It turns 🟡 when a change is waiting for your OK, and comes off when you turn NextSet off.
- **Weights your gym really has:** enter a machine's pin weights and NextSet moves to the next real one (52 → 59 kg); it also learns the weights you log so odd dumbbells round right.
- **Preview first:** each routine's Rules page shows what NextSet would write from your last workout, before anything changes.
- **Off days aren't misses:** a session far below the last one at the same weight (under 70% of the reps) holds the target without counting toward a deload.
- **A per-set aim:** notes say exactly what to try next, e.g. "keep 53 kg and aim for 12, 9, 9".
- **Never misses a workout:** webhook first; if Hevy's call doesn't arrive, opening the dashboard (and an hourly check) picks it up.
- **Warm-ups follow the work:** when the working weight changes, warm-up sets scale with it (40 kg at 60 kg work becomes 42.5 kg at 62.5 kg), rounded to your plates. One switch per routine.
- **Acknowledges every session:** every logged exercise gets a `NextSet:` note after each workout, even when the weight holds ("Below 8 reps. Holding 53 kg (miss 1 of 2)").
- **Explains itself:** each change adds a `NextSet:` note to the exercise (as a Hevy pinned note), such as *"Did 12, 12, 12 at 60 kg (range 8-12). Next: 62.5 kg."* Your own notes stay as they are.
- **You're in control:** a feed shows before and after for every change. Undo puts back exactly what NextSet changed and keeps edits you made in Hevy since. With "ask me first", every change waits for your approval.
- **Single-arm and single-leg tracking (Hevy can't do this):** add an exercise twice to a routine and NextSet treats the copies as left and right. Each side progresses on its own reps, they can be kept at the same weight (the stronger side waits for the weaker one), and the Progress page shows the gap between them. Sides can also be set by hand.
- **Progress page:** for every exercise, how often you beat your last session (more weight, or more reps at the same weight), a dated timeline, a target-weight chart, best estimated 1RM, streaks and stall warnings. A public example is at [/demo](https://nextset-hevy.netlify.app/demo).
- **Follows your routine edits:** add, remove, reorder or rename exercises in Hevy and the dashboard picks it up on your next visit. Rules and progress stay with each exercise, even if it moves.
- **Stall flags:** if an exercise's estimated 1RM hasn't improved in 3 sessions, NextSet suggests a deload. It never acts on a stall by itself.
- **Safe edits:** only working-set weights and reps change. Warm-ups, drop sets, supersets, rest times and notes are preserved.
- **Reliable:** webhook signatures are verified, duplicate deliveries are ignored, refresh tokens are rotated without races, and an hourly sync catches any missed webhook.
- **No Hevy Pro needed.**

| Rule | Adds weight when | Backs off when |
| --- | --- | --- |
| Double progression | every set hits the top of the rep range | 2 sessions below the range: −10% |
| Linear | every set hits target reps | 3 misses in a row: −10% |
| RPE target | top RPE ≥ 1 under target | top RPE ≥ 1 over target |
| Top set + back-offs | top set hits target reps | back-offs follow at a set % |
| GZCLP | the stage passes | the stage fails: next stage; after the last stage, reset at 85% |
| Hold | never | never |

![Changes feed](docs/screenshots/2-changes-feed.png)

## How it works

1. **Connect** with Hevy OAuth. Scopes: `read-workout`, `modify-routine`, `read-exercise`.
2. **Pick routines.** Rules are guessed per exercise: a rep range becomes double progression, fixed reps become linear, timed or bodyweight exercises are held.
3. **Hevy POSTs `workout.created`** to `/api/webhook`. The signature is checked, and NextSet answers 200 and processes in the background.
4. The job fetches the workout and its routine, runs the rules engine (`lib/rules/engine.ts`, pure functions), saves a snapshot, and `PUT`s the updated routine.

![Rule editor](docs/screenshots/3-rules.png)

## Tech

- Next.js 15 (App Router, server actions) on Netlify
- Netlify Blobs for storage (no database to set up). Tokens are encrypted with AES-256-GCM.
- A scheduled Netlify Function (`netlify/functions/sync.mts`) runs hourly as a catch-up
- 91 tests with Vitest: every rule in kg and lb, routine field preservation, duplicate webhooks, ask-first, undo, sync, routine refresh, left/right pairs and progress stats
- `bench/latency.ts` measures storage requests per page at realistic latency (Progress: 601 requests and 2.5 s before the history document, 2 requests and ~50 ms after)
- A 29-check browser test (`scripts/e2e.mjs`) runs the whole flow against a mock Hevy

```bash
npm install
npm test          # 47 tests
npm run build
```

### Run the whole flow locally (no Hevy account needed)

`scripts/mock-hevy.mjs` stands in for Hevy's OAuth and API:

```bash
export NEXTSET_MEMORY_KV=1 HEVY_CLIENT_ID=test HEVY_CLIENT_SECRET=test-secret SESSION_SECRET=$(openssl rand -hex 32) \
  APP_URL=http://localhost:3000 HEVY_API_URL=http://localhost:4010 \
  HEVY_TOKEN_URL=http://localhost:4010/api/token HEVY_AUTHORIZE_URL=http://localhost:4010/oauth/authorize
node scripts/mock-hevy.mjs &
npm run build && npm start
# open http://localhost:3000, connect, pick "Push A", then fire a workout:
curl "http://localhost:4010/_fire?w=W1"
# or run the full browser test (26 checks: connect, setup, webhook, notes kept, green light, edit routine in Hevy, progress, undo):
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

NextSet stores your Hevy user ID and username, encrypted tokens, your rule settings, and a history of its own changes with routine snapshots for undo. It doesn't keep workouts, never sells or shares data, and never uses it to train AI. "Delete all my data" removes everything immediately. See [/privacy](app/privacy/page.tsx).

## Licence

MIT. NextSet is an independent project built on the Hevy API and is not made or endorsed by Hevy.
