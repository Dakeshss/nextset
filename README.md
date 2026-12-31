# NextSet

**Never work out what to lift next.** Save a workout in Hevy, and NextSet writes your next session's weights and reps into that same routine, with a note saying why.

**[Try it now](https://nextset-hevy.netlify.app/#try)** · **[The whole app, no login](https://nextset-hevy.netlify.app/demo)** · **[Every rule, worked through](docs/rules.md)**

<p align="center">
  <img src="docs/screenshots/demo.gif" width="820" alt="A green weight plate fills as reps are logged. Saving the workout turns it from 60 to 62.5 kg, and the new weights, a note and the plates to load appear in the Hevy routine">
</p>
<p align="center"><sub>Each set fills its piece of the plate. When the rim is full, the weight goes up. This runs the same rules engine as the live app.</sub></p>

Entered in the **Utility** category of [Hevy Labs 2026](https://www.hevyapp.com/labs/). Free, and no Hevy Pro needed.

## The difference in one table

Most progression tools tell you what to lift. You still have to put it into Hevy.

| | Doing it by hand | An app that suggests | **NextSet** |
| --- | --- | --- | --- |
| **Where your next target is** | In your head | In another app | **Already in your Hevy routine** |
| **What you do after a workout** | Work it out, edit every set | Read the advice, edit every set | **Nothing** |
| **Warm-ups, deloads, left and right** | You edit them | You edit them | **Already edited** |
| **If something hurt** | You remember, hopefully | Open the app and tell it | **Type “hurt” on the exercise in Hevy** |
| **If you disagree** | Edit it back | Ignore it | **Undo in one tap, or approve changes first** |

## Eight reasons to pick NextSet

**1. You can answer it from inside Hevy.** Type “too heavy”, “shoulder hurt” or “slept badly” on the exercise while you train. NextSet reads it when you save, acts on it and writes back. A fixed list of phrases, no AI. [What each one does](docs/rules.md#answering-from-inside-hevy)

**2. It helps your weaker side catch up.** Hevy has no left/right split. Add an exercise twice and NextSet treats the copies as left and right: each side progresses on its own reps, the stronger side waits for the weaker one, and you can watch the gap close session by session. [Tests](tests/sides.test.ts)

**3. It finishes the job in Hevy.** The new weights, the reason, the reps you gained (“+3 reps on last time”) and the plates to load (“Load 20 + 1.25 a side”) are in the routine before your next session. Managed routines show 🟢 in your Hevy list, or 🟡 when a change is waiting for your OK.

**4. It runs *your* program.** Double progression, linear, RPE, top set + back-offs, GZCLP or hold, chosen per exercise. Keep your PPL, GZCLP or coach's plan. [Every rule, session by session](docs/rules.md)

**5. It only asks for weights your gym has.** Photograph a machine's weight stack and NextSet reads the numbers, works out the ones hidden behind the pin, and moves you from 52 to 59 kg, not to a 54.5 kg that doesn't exist. The photo is read on your phone and never uploaded. It also learns from the weights you log, and warm-ups scale with your working sets. [How to take the photo](docs/rules.md#weights-your-machine-has) · [Tests](tests/stack.test.ts)

**6. It knows life happens.** After two weeks away, your weights drop a little before your first session back, then climb in bigger steps to where you were. One session far below your last counts as an off day, not a miss. Repeated misses trigger a deload, and a lift that's really stuck gets [three ways out](docs/rules.md#when-a-lift-is-stuck).

**7. It's careful with your routines.** Preview before anything is written, undo afterwards, or approve every change first. Your notes, supersets, rest times and folders stay as they are. A guard refuses jumps that look like a typo, and an interrupted run never raises a weight twice. Download or delete everything it stores, any time. [Tests](tests/process.test.ts)

**8. It works without routines too.** Plenty of people build the workout as they go. My lifts reads your recent workouts when you connect and shows the next target for every exercise you log, in the rep range you already train it in. No setup, and nothing in Hevy is touched. [How it decides](docs/rules.md#lifts-without-a-routine) · [Tests](tests/lifts.test.ts)

## See it

| Your next workout, ready | Left and right, and every session |
| --- | --- |
| ![Home screen with a weight plate per exercise, next weights and a choice for a stuck lift](docs/screenshots/2-home.png) | ![Progress page with the left and right plates and the gap closing over time](docs/screenshots/4-progress.png) |

| One workout, start to finish | Answering from Hevy |
| --- | --- |
| ![Landing page story: the new weight and note waiting in the Hevy routine](docs/screenshots/1-story.png) | ![Typing too heavy on an exercise and NextSet lowering the weight](docs/screenshots/3-replies.png) |

**Every machine is different, so show it yours**

![A weight stack with its labels read, and the four hidden behind the cord filled in](docs/screenshots/5-stack.png)

In NextSet: open a routine's **Rules**, find the exercise, press **Photograph the stack**, check the numbers, **Use these**, **Save rules**. No machine nearby? Any photo of a weight stack works, and you can try it on the [landing page](https://nextset-hevy.netlify.app/) without an account.

**No routine? My lifts has the next target for everything you log**

![My lifts: each exercise with its next weight, and one opened to show why, the plates to load and the last sessions](docs/screenshots/6-lifts.png)

<sub>Screenshots use example data.</sub>

## Test it yourself

1. **Without an account:** open the [full demo](https://nextset-hevy.netlify.app/demo). It's the real app with a made-up lifter: press “Finish the next workout” a few times, pick a way out for the stuck overhead press, undo something, then open Progress.
2. **With Hevy:** [connect](https://nextset-hevy.netlify.app/), tick a routine, then save a workout started from it. Open the routine again in Hevy: the new weights and the `NextSet:` note are there.
3. **Talk to it:** type “too heavy” in an exercise's note during the workout and see what comes back.
4. **Left and right:** put the same exercise in a routine twice and log different reps on each.
5. **Show it a machine:** on a routine's Rules page, press “Photograph the stack”. It then moves between the weights on that machine.
6. **Pick your reps:** in Settings, choose 6-8, turn on “Change the lifts I already have too”, and open the routine in Hevy. Undo it from Home.
7. **Skip routines:** log any workout in Hevy without one, then open Lifts. The next target for each exercise is there.
8. **Put it on your phone:** add NextSet to your home screen and it opens like an app.

## The rules

| Rule | Adds weight when | Backs off when |
| --- | --- | --- |
| Double progression | every set hits the top of the rep range | 2 sessions below the range: −10% |
| Linear | every set hits target reps | 3 misses in a row: −10% |
| RPE target | top RPE ≥ 1 under target | top RPE ≥ 1 over target |
| Top set + back-offs | top set hits target reps | back-offs follow at a set % |
| GZCLP | the stage passes | the stage fails: next stage; after the last stage, reset at 85% |
| Hold | never | never |

Double progression defaults to 8-12 reps. Prefer to train heavier or lighter? Pick 4-6, 6-8, 8-12, 12-15 or your own range when you set up, or later in Settings, and NextSet puts it on every weighted lift, in Hevy too, with one Undo per routine. Weights round to 2.5 kg or 5 lb on barbells and 2 kg on dumbbells, all adjustable, in kg or lb.

## How it works

1. **Connect** with Hevy OAuth. Scopes: `read-workout`, `modify-routine`, `read-exercise`.
2. **Pick routines.** A rule is guessed for each exercise: a rep range becomes double progression, fixed reps become linear, and timed or bodyweight exercises are held. Or choose one rep range for all your weighted lifts. No routines? Leave them unticked and use My lifts.
3. **Save a workout.** Hevy POSTs `workout.created` to `/api/webhook`. NextSet checks the signature, answers straight away and does the work in the background.
4. **The routine is updated.** The rules engine ([`lib/rules/engine.ts`](lib/rules/engine.ts), pure functions, no AI) works out the next session. NextSet saves a snapshot for undo, then writes the routine.

If a webhook doesn't arrive, opening NextSet or the hourly check picks the workout up. Routines you edit in Hevy are re-read on each visit, and every exercise keeps its rule and progress even if you move it.

## Engineering

- **255 unit tests**: every rule in kg and lb, replies typed in Hevy, crashes before and after the Hevy write, duplicate webhooks, token refresh races, undo, redo, left/right pairs and reading weight stacks.
- **145 browser checks** in eight scripts ([`scripts/`](scripts)) that run the whole flow against a mock Hevy: connecting, workouts, replies, stuck lifts, comebacks, approvals, undo, choosing a rep range, training without routines, export, reading a weight stack photo, the demo and the landing page.
- **Accessible:** no WCAG A or AA problems found by axe on any page, and the animations switch off with your phone's reduced-motion setting.
- **Fast pages:** Home shows in 0.1 s and checks Hevy behind the page, instead of making you wait 4.6 s for it. Setting up ten routines takes 2 to 3 s instead of 26 ([`bench/speed.ts`](bench/speed.ts), simulated delays). The landing page and demo are plain files on a CDN.
- **Hard to lose a workout:** the place NextSet has checked up to only moves on once every workout before it is dealt with, and a write cut off part-way is finished later, once. [Tests](tests/audit.test.ts)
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
npm i --no-save puppeteer-core && node scripts/e2e.mjs   # or e2e-replies, e2e-range, e2e-lifts, e2e-demo, e2e-landing
```

## Deploy your own

1. Create an OAuth app at [developers.hevy.com/apps](https://developers.hevy.com/apps):
   - Redirect URI: `https://YOUR-SITE/api/oauth/callback`
   - Webhook URL: `https://YOUR-SITE/api/webhook`
   - Scopes: `read-workout`, `modify-routine`, `read-exercise`
2. On Netlify, import this repo and set the environment variables `HEVY_CLIENT_ID` and `HEVY_CLIENT_SECRET`. `SESSION_SECRET` is optional; without it a key is derived from the client secret.
3. Deploy. Netlify Blobs and the hourly sync work automatically.

## Privacy

NextSet stores your Hevy user ID, username and profile picture link, encrypted tokens, your settings, a history of its changes with the sets behind them, routine snapshots for undo, and the exercises, weights and reps from your last 60 workouts for My lifts. Notes typed during a workout are read for a few phrases and not kept. It never sells or shares your data and never uses it to train AI. "Delete all my data" removes everything immediately. [Full privacy page](https://nextset-hevy.netlify.app/privacy)

## Licence

MIT, apart from the parts below, which keep their own licences:

- Reading weight stacks: [PP-OCRv6](https://github.com/PaddlePaddle/PaddleOCR) text models (Apache 2.0, cut down to digits and Latin letters) run by [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT).
- The rolling weight on the big plates: [React Bits](https://github.com/DavidHDev/react-bits) Counter ([MIT + Commons Clause](app/components/react-bits/LICENSE.md)).

 NextSet is an independent project built on the Hevy API and is not made or endorsed by Hevy.
