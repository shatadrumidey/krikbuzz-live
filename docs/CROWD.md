# The Crowd

A command-line tool that runs thousands of simulated fans against `lab` (never `demo`), records what each one received, and compares every fan with the database.

## Run it

```
pnpm crowd:users                       # once: 1,000 test fans + tokens in crowd/users.json (database access needed)
pnpm crowd --start --fans 1000 --mode match-day --minutes 3 --out runs/r1000.json
pnpm crowd --url https://example.org --fans 50 --mode uniform --minutes 3    # a deployed server
```

Options: `--url --match --fans --mode uniform|match-day --minutes --seed --ramp-per-second --out --users --start --record --stay`.
`--url` may list several servers separated by commas (`--url http://localhost:3001,http://localhost:3002`): fans spread over them and move to the next one when theirs closes or cannot be reached, as a load balancer would. `--stay` (with more than one server) makes a fan keep trying its own server and not move to the other, so a stopped server leaves its half of the crowd waiting until it is back. `--record file` writes the run for The Stands (see `docs/STANDS.md`); paths are relative to the `crowd` folder.
`--start` asks the admin account (`ADMIN_EMAIL`, `ADMIN_PASSWORD`) for a fresh `lab` match first. The same `--seed` gives the same crowd.

## Modes and fan types

`uniform`: every fan is Steady, connecting at the ramp rate. `match-day`: the mix below. The shares live in `crowd/src/config.ts` and are printed beside every result; they are assumptions from the plan, not measurements.

| Type | Share | What it does | What it stresses |
|---|---|---|---|
| steady | 45% | connects, watches | memory, plain delivery |
| rusher | 20% | arrives within 10 s of a wicket as a new fan | connection bursts, replay |
| tunnel | 12% | drops 1 to 3 times for 3 to 20 s, returns with its last ball | replay correctness |
| lastsecond | 10% | predicts 0.1 to 1 s before the next over locks | the prediction lock |
| chatter | 8% | posts a line after a wicket, four or six | chat fan-out |
| slowphone | 4% | stops reading its socket for 15 to 40 s | one slow reader must not delay others |
| troll | 1% | abusive text, spam, double predictions, late predictions | every rule the server enforces |

Chat lines come from `crowd/data/chat-lines.json` (hand-written). Trolls reuse the blocked messages in `tests/moderation.json`. There is no AI call per fan.

To add a type: write one file in `crowd/src/types/` that exports `{ name, arrival, start?, onBall?, leaving? }` and add it to `registry.ts` and to `SHARES`.

## What it checks

For each fan: every ball from its first to the newest ball must be present once and in order, and every ball must exist in the database (read from `/api/matches/:id/balls`). A fan still connected at the end must also have the newest ball. A slow phone is only checked for gaps inside what it read. The run exits with an error if anything is missing, repeated, out of order, or unknown, or if a fan never connected.

It also reports: fans connected, failed connection attempts, reconnects, delay p50, p99 and max of live balls (catch-up balls are not counted as delay), how long catching up took, and HTTP status counts by action (for example 422 for blocked chat, 409 for a late prediction).

## Is the tool itself the bottleneck?

The tool measures its own event-loop delay. If its 99th percentile is over 50 ms, it prints "these delays cannot be trusted". Delays use the server's `serverTime` from ping/pong to correct for clock difference. Delays go into a 1 ms histogram and each fan's balls into typed arrays; only the one controller connection parses whole balls, every fan only looks for `seq` and `bowledAt`.

## Not yet done

- The 10,000-fan runs, the second machine and `docs/CROWD-REPORT.md` (they need the Azure machines).
- The seat report message (`seen`) and live mode for The Stands. `--record` is done and plays back at `/stands`.
