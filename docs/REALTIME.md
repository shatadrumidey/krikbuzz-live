# How a ball reaches a phone

## The path of one ball

```
                       every 2500 ms, measured from a plan
  worker (one leader, Postgres advisory lock)
     |
     |  1. one transaction: insert ball + lock over (first ball) + score (last ball) + save commentary
     v
  Postgres  <-------------------------------------------------------------+
     |                                                                     |
     |  2. only after commit: PUBLISH match:demo  (the ball)               |
     |                        PUBLISH events:demo (commentary, over result, leaderboard)
     v                                                                     |
  Redis pub/sub  (may drop a message, may be down)                         |
     |                    |                                                |
     | subscribe          | subscribe                                      |
     v                    v                                                |
  server-1             server-2         3. each server's MatchFeed         |
  MatchFeed            MatchFeed           - next seq? push to the room    |
     |                    |                - seq jumped? read the gap from -+
     |                    |                  Postgres first, then push
     |                    |                - every 3 s: is Postgres ahead?
     |                    |                  (catches a dropped LAST ball)
     v                    v
  Room (fans 0-9,999)  Room (fans 10,000-19,999)
     |                    |
     v                    v
  phones               phones         4. one pre-made byte buffer per ball,
                                         sent to every live fan
```

Rules that keep it correct:

- **Save, then publish.** A ball that is in Redis is always already in Postgres.
- **No gap, no repeat, no reordering.** A feed only pushes `latestSeq + 1`. Anything else makes it read the missing balls from Postgres first.
- **Join, then read, then drain.** A fan is added to the room *before* history is read. Balls bowled meanwhile wait in the fan's queue; the queue is sent after the history, skipping seqs already sent. Reading first loses a ball (test: "the wrong order loses the ball bowled in between").
- **Commentary and chat are not balls.** Lines for the last two balls go out in the same step as "going live". Chat is batched every 250 ms.

## When Redis drops or dies

| What happens | What the system does | Proved by |
|---|---|---|
| Redis loses 5% of messages | The next ball that arrives repairs the gap from Postgres. Every 3 s each server also checks Postgres for a newer ball. | `redisdrop.test.ts`: 1,000 balls, 2 servers, 5% dropped, 60+ fans joining at random points: every fan gets every ball once, in order. Removing the gap fill makes it fail. |
| The last ball of an over or match is the one lost | The 3 s check finds it. | same file, second test |
| Redis stops for 20 s | The worker keeps bowling (publish failure is logged, the ball is already saved). Servers poll Postgres every 3 s, so fans get balls up to about 3 s late instead of in 30 ms. HTTP keeps answering. Chat and rate limits fall back to each server's own memory. | `pnpm drill:redis` |
| Redis comes back | Servers resubscribe by themselves. Delay returns to about 50 ms. No restart. | `pnpm drill:redis` |
| Redis is down when a server starts | The server comes up, serves from Postgres, and joins pub/sub when Redis returns. | checked by hand on port 3003 |

## Shutting down

On SIGTERM a server stops taking new connections, closes every fan with code 1012 ("restarting"), and exits within 5 s. Fans reconnect with `since=<last seq>` (and their `seatKey`) to the other server and receive exactly the balls they missed. Test: `drain.test.ts`.

## Two servers

Same code, different settings: `PORT`, `SERVER_NAME`, `SEAT_BASE` (0 for server-1, 10000 for server-2). Each holds up to 10,000 fans. Run both locally:

```
pnpm dev                                  # server-1 on 3001, worker
cd apps/server
PORT=3002 SERVER_NAME=server-2 SEAT_BASE=10000 pnpm exec tsx --env-file=../../.env src/index.ts
```

Then `TARGET_URL=http://localhost:3002 pnpm contract` runs the whole contract suite against server-2.

## The Redis drill

`pnpm drill:redis` connects fans to both servers, stops the Redis container for 20 s, then starts it again. It prints missing, repeated and out-of-order balls per server, how long HTTP took to answer during the outage, and the delay of the last balls after recovery. It exits with an error if any ball is missing, repeated or out of order, if HTTP fails, or if delay does not return to normal.
