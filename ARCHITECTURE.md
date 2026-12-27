# Architecture

## Diagram

```mermaid
flowchart LR
  W[Worker: one leader bowls a ball every 2.5 s] -->|1. save in one transaction| P[(PostgreSQL)]
  W -->|2. then publish| R[(Redis)]
  R --> S1[Server 1]
  R --> S2[Server 2]
  S1 -.->|read any missed balls| P
  S2 -.->|read any missed balls| P
  S1 -->|WebSocket| F1[Phones]
  S2 -->|WebSocket| F2[Phones]
  F1 -->|HTTPS: sign in, predict, chat, ask| S1
  F2 -->|HTTPS| S2
```

All of it runs on one Azure VM with Docker Compose, behind Caddy for HTTPS.

| Folder | Contents |
|---|---|
| `apps/server` | HTTP API and WebSocket hub |
| `apps/worker` | bowls the balls; prepares matches, commentary and radio clips; sends wicket alerts |
| `apps/web` | the phone-first web app |
| `packages/engine` | the match simulator: pure code, no clock and no `Math.random` |
| `packages/client-core` | reconnect, gap detection and TV Sync |
| `packages/commentary` | commentary lines and the checker for AI-written text |
| `packages/shared`, `db`, `ai` | shared types, database schema, AI providers and their daily limits |

## Data model

```mermaid
erDiagram
  users ||--o{ predictions : makes
  overs ||--o{ predictions : receives
  users ||--o{ chat_messages : writes
  users ||--o{ push_subscriptions : registers
  match_runs ||--o{ balls : contains
  match_runs ||--o{ overs : contains
  balls ||--o| commentary : has
```

| Table | Holds | Rule the database enforces |
|---|---|---|
| `users` | email, password hash, name, role | email is unique |
| `match_runs` | one full T20 inside a looping match | |
| `balls` | every ball, with its `seq` | one ball per match and `seq` |
| `overs` | open, locked, scored or void; runs | one row per over |
| `predictions` | bucket and points | **one per user per over** |
| `chat_messages` | text, and whether it was blocked | |
| `commentary` | the line for a ball | one per ball |
| `planned_matches`, `planned_balls` | matches prepared in advance | no route ever reads them out |
| `radio_clips`, `line_library` | prepared audio and lines | |
| `ai_calls` | calls per model per day | used to stay within free limits |
| `push_subscriptions` | where to send wicket alerts | |

The full schema is in `packages/db/src/schema.ts`.

## How a reconnecting fan gets the balls it missed

Every ball has an integer `seq` that goes up by one and never resets.

1. The phone remembers the last `seq` it saw and reconnects to `/ws?matchId=demo&since=<seq>`, waiting 0.5 s to 15 s between tries.
2. The server **first** adds the phone to the room, so balls bowled from now on wait in its queue.
3. **Then** it sends every ball after `since`, from memory or, for a phone far behind, from PostgreSQL.
4. **Then** it sends the queue, skipping anything already sent, and the phone is live.

Doing step 3 before step 2 loses a ball bowled in between, and a test shows exactly that. A ball is saved before it is published, so a message Redis drops is read back from PostgreSQL. More in [docs/REALTIME.md](docs/REALTIME.md).

**`since=0` or no `since`** (a new fan) starts at the first ball of the previous match, not the first ball ever. The brief does not say how far back to go, and "everything" grows without limit on a match that never ends. The same rule applies to `GET /api/matches/:id/balls`. Any `since` above 0 returns every later ball.

## How the AI is stopped from inventing stats

The AI never writes a number or a player's name.

- **Ask.** Keyword rules pick a lookup. The lookup reads the saved balls. Code puts the facts into a sentence written beforehand. A model is used only when the rules are unsure, and may only reply with the name of a lookup and its inputs. A question no lookup covers is refused.
- **Commentary.** A model writes lines with blanks such as `{batter}` and `{zone}`. A checker rejects any line with a digit, a number word, a player name, or a word that does not fit the ball. Code fills the blanks from the ball. The checker does not catch everything, so the lines were also read by hand and wrong ones deleted.
- **No waiting.** Commentary is written in advance, so a slow or unavailable model cannot delay a ball.

On 60 test questions Ask answered 40 correctly and refused 20, with no wrong number. The rules were improved after seeing those questions; on the first run of 20 unseen ones, 17 were handled and none showed a wrong number. See [docs/EVAL.md](docs/EVAL.md).

## Trade-offs

| Picked | Instead of | Why, and what it costs |
|---|---|---|
| WebSocket | server-sent events | One connection for balls, chat and TV Sync. Needs its own reconnect logic |
| Save, then publish | publish first | A ball a phone sees is always stored. Adds a database write before each send |
| Redis pub/sub | Kafka or a queue | Small and simple. It can drop messages, so servers repair gaps from PostgreSQL |
| Lock the over with the first ball; save predictions in 50 ms batches | check, then insert | No late prediction can slip in. A reply can take 50 ms longer. See [docs/LOCK-TEST.md](docs/LOCK-TEST.md) |
| AI text written in advance | a model call per ball | Fast, checked and within free limits. Lines are more general |
| Fixed sentences for Ask | letting the model phrase answers | No invented numbers. Fewer questions can be answered |
| One VM | several machines | Cheap. If it goes down, the site goes down |

## Security

- Passwords are hashed with Argon2; sign-in uses bearer tokens.
- The role is read from the database on each admin request. A role sent by a client is ignored.
- All input is checked with Zod. Secrets come from environment variables only.
- Failed logins, sign-ups and chat are rate limited.

## Measured

| Test | Result |
|---|---|
| 50 simulated fans on the live link, 2 minutes | 0 missing, repeated or out of order; delay median 94 ms, p99 252 ms |
| 1,000 fans, everything on one laptop | 0 missing, repeated or out of order; p99 95 ms |
| 5,000 fans, everything on one laptop | 0 missing; p99 666 ms |
| Redis dropping 5% of messages | every fan still got every ball once, in order |

The laptop runs are not a capacity claim: the fans and the servers shared one machine.

## What breaks first at 100,000 fans

This is reasoning from the design, not a measurement.

- **Seats.** A server is set to take 10,000 fans, so two stop at 20,000. 100,000 needs about ten, and they cannot all sit on the VM that also runs PostgreSQL and Redis. That VM goes first.
- **Everyone reconnecting at once.** After a restart, 100,000 phones ask for missed balls together. Recent balls come from server memory, but sign-ins and predictions still reach PostgreSQL. The reconnect wait is randomised to spread them.
- **Fan-out.** One ball every 2.5 s to 100,000 phones is 40,000 sends a second. Each server builds the bytes once, sends the same buffer to all, and drops a phone more than 1 MB behind.
- **Chat.** Sent one message at a time it would be far larger than the score. It is already batched (at most 8 messages every 250 ms); next would be splitting fans into chat rooms.

## What would come next

Run the 10,000-fan test on a second machine, move PostgreSQL and Redis off the app VM, and add more servers behind a load balancer.
