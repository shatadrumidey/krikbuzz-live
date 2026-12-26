# Krikbuzz Live

A real-time cricket match centre. A simulator plays T20 matches without stopping, and every phone watching gets each ball, a line of commentary, a prediction game, chat and "Ask the match".

**Live:** https://krikbuzz-live.indiasouthcentral.cloudapp.azure.com (match id `demo`)

## Run it locally

Needs Node 24, pnpm and Docker Desktop. Works in PowerShell or Git Bash.

```
pnpm install
cp .env.example .env      # set JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD; AI keys are optional
docker compose up -d      # Postgres and Redis
pnpm db:migrate
pnpm dev                  # server, worker and web on http://localhost:5173
```

| Command | What it does |
|---|---|
| `pnpm check` | types, lint and unit tests |
| `pnpm contract` | contract tests; `TARGET_URL` picks the laptop or the live link |
| `pnpm crowd` | simulated fans that check every ball they receive ([docs/CROWD.md](docs/CROWD.md)) |
| `pnpm drill:redis` | stops Redis for 20 s and checks that no ball is lost |

## How it is built

```
worker (one leader) -- save ball in one transaction --> Postgres
        |                                                  ^
        +-- then publish --> Redis --> server-1, server-2 -+  (gaps are read back)
                                            |
                                            +--> phones over WebSocket
```

| Folder | Contents |
|---|---|
| `apps/server` | HTTP API and WebSocket hub (Fastify, ws) |
| `apps/worker` | bowls the balls; builds matches, commentary lines and radio clips in advance |
| `apps/web` | the phone-first web client (React, Vite, Tailwind) |
| `packages/engine` | the match simulator: pure code, no clock and no `Math.random` |
| `packages/client-core` | reconnect, gap detection and TV Sync |
| `packages/commentary` | commentary lines and the checker every AI-written line must pass |
| `infra` | one Azure VM with Docker Compose; a push to `main` deploys ([infra/README.md](infra/README.md)) |

Rules are in [docs/SPEC.md](docs/SPEC.md), choices and what they replaced in [docs/DECISIONS.md](docs/DECISIONS.md).

## Wicket notifications

Sign in, open the menu, then Settings, and turn on **Wicket alerts**. Each wicket in the demo match then shows a notification, also with the tab in the background. On an iPhone this needs iOS 16.4 or later and the site added to the home screen first. The server needs `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (see `.env.example`); without them the toggle is hidden.

## How a reconnecting fan gets the balls it missed

Every ball has an integer `seq` that goes up by one and never resets.

1. The phone remembers the last `seq` it saw and reconnects to `/ws?matchId=demo&since=<seq>`, waiting 0.5 s to 15 s between tries.
2. The server **first** adds the phone to the room, so balls bowled from now on wait in its queue.
3. **Then** it sends every ball after `since`, from memory or, for a phone far behind, from Postgres.
4. **Then** it sends the queue, skipping anything already sent, and the phone is live.

Doing step 3 before step 2 loses a ball bowled in between, and a test shows exactly that. A ball is saved before it is published, so a message Redis drops is read back from Postgres. More in [docs/REALTIME.md](docs/REALTIME.md).

**`since=0`** (a new fan) starts at the first ball of the previous match. The brief does not say how far back to go; "everything ever" grows without limit on a match that never ends.

## How the AI is stopped from inventing stats

The AI never writes a number or a player's name.

- **Ask the match.** Keyword rules (English and Hinglish) pick a tool. The tool reads the saved balls. Code puts the facts into a sentence written beforehand. A model is used only when the rules are unsure, and it may only reply with the name of a tool and its arguments. A question no tool covers is refused.
- **Commentary.** A model (Groq, `openai/gpt-oss-120b`) writes lines with blanks such as `{batter}` and `{zone}`. A checker rejects any line with a digit, a number word, a player name, or a word that does not fit the ball (a "pull" on a drive, a boundary on a single). Code fills the blanks from the ball. The checker does not catch everything (it let through a no-ball line that gave the penalty run to the batter), so every line was then read and the wrong ones deleted.
- **Innings summaries.** The same model wrote the sentences for the end-of-innings card. Plain rules pick the three highlights from the balls, and code fills in the names and numbers.
- **When the model is called.** The lines are written **in advance**, not while the ball is bowled, so a slow or unavailable model cannot delay a ball and the free quota is not spent per ball. Where no AI line fits, a hand-written one is used. In 30 simulated matches 7,025 of 7,052 balls (99.6%) got an AI-written line.

On 60 test questions the rules-only Ask handled 40 correctly and refused 20 correctly with no wrong number. A model given the scorecard and left to answer freely had 3 wrong answers and 1 misleading one. The rules were improved after seeing those questions; on the first run of 20 questions they had never seen, 17 were handled and none showed a wrong number. Full table in [docs/EVAL.md](docs/EVAL.md).

## Predictions

A fan picks the runs of the next over: `0-5`, `6-10` or `11+`. The over locks in the same database transaction as its first ball, so no prediction can slip in after it. Right is 10 points, one bucket away is 3. Four ways of saving under load were measured in [docs/LOCK-TEST.md](docs/LOCK-TEST.md).

## What has been measured

| Test | Result |
|---|---|
| 50 simulated fans on the live link, 2 minutes | 0 missing, repeated or out of order; delay median 94 ms, p99 252 ms, worst 686 ms |
| 1,000 fans, everything on one laptop | 0 missing, repeated or out of order, p99 95 ms |
| 5,000 fans, everything on one laptop | 0 missing, p99 666 ms |
| Redis dropping 5% of messages | every fan still got every ball once, in order |

The laptop runs are not a capacity claim: the fans and the servers shared one machine.

## What breaks first at 100,000 fans

This is reasoning from the design, not a measurement.

- **Seats.** A server is set to take 10,000 fans, so two servers stop at 20,000. 100,000 needs about ten, and they cannot all sit on the one VM that also runs Postgres and Redis. That VM goes first.
- **Everyone reconnecting at once.** After a restart, 100,000 phones ask for missed balls together. Recent balls come from each server's memory, but sign-ins and predictions still reach Postgres. The reconnect wait is randomised to spread them.
- **Fan-out.** One ball every 2.5 s to 100,000 phones is 40,000 sends a second. Each server builds the bytes once and sends the same buffer to everyone, and drops a phone more than 1 MB behind.
- **Chat.** Sent one message at a time it would be far larger than the score. It is already batched (at most 8 messages every 250 ms); the next step would be splitting fans into chat rooms.

The 10,000-fan run has not been done.

## Known limits

- One machine: if it goes down, the site goes down.
- AI commentary lines are written ahead and are general: they say less about the shot than the hand-written ones.
- Not yet checked on a real phone, with a screen reader or by keyboard alone.
