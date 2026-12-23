# TV Sync and the catch-up strip

Streams run behind the ground. A score app that shows a wicket 28 s before the TV does spoils the match. TV Sync makes the whole app run as far behind as the fan's TV.

Everything here is plain TypeScript in `packages/client-core`, used by the phone app and the `/tv` page (both still to be built) and tested with a fake clock.

## How it works

1. **Server time.** `ServerClock` learns the server's clock from `welcome.serverTime` and from ping/pong (the sample with the shortest round trip wins). The phone's own clock is never trusted.
2. **Typing the over.** The fan types what the TV shows, for example `11.2` (also `11,2` or `11`). `syncFromOver` finds the latest ball of the current run with that `overLabel`, only among balls from the last 120 s, so the same label from the other innings cannot match. The delay is `server now - bowledAt`. Plus and minus one second buttons call `nudge`.
3. **Refusal.** A typing mistake, an over that has not been bowled and nonsense all give the same message: "We could not match that over. Check the number and try again." Nothing about the current over is revealed, and the delay does not change.
4. **One gate.** Every server message goes through `Gate` inside `LiveStore`: balls, commentary, over results, leaderboard, summaries, recaps and each chat message. An item is released when server time reaches its time plus the delay, in time order. A ball comes before its commentary at the same time. With no delay everything passes at once.
5. **What counts as an item's time.** Balls: `bowledAt`. Commentary, over result, leaderboard and summary: the new `at` field the worker adds (the time of the ball they belong to). Chat: `createdAt`. A message with no time is held for the full delay, so it can only be late, never early.
6. **Lowering the delay** releases the held items that are now due, in order. Raising it only affects what comes next.
7. **Predictions.** Locks use real match time. With a delay over 10 s the prediction card says "Predictions need live mode" (`predictionsAllowed`).
8. **No leaks.** `LiveStore.state` holds only released items. The page title and every notification must be built from `headline(state)`, never from the socket. A test checks that no released item is newer than the delay.

## The chip

"Live" under one second behind, otherwise "TV, 28 s behind" (`chipLabel`).

## Catch-up strip

After a reconnect that replays two or more balls, `LiveStore` sets `state.missed` to "You missed 14 balls: 23 runs, 1 wicket", worked out from the replayed balls. A brand new fan sees no strip. Over 30 missed balls, `collapseByOver` turns them into one row per over. The strip passes through the gate too, so it cannot show runs from balls the TV has not reached.

## Proof

- `pnpm --filter @krikbuzz/client-core test`: 17 tests with a fake clock. Nothing appears early across 60 balls with a 28 s delay; a phone and a `/tv` store with the same delay show a wicket at the same millisecond; delay changes release in order.
- `pnpm --filter @krikbuzz/client-core live-check` (server and worker running): connects to a real server, syncs a "phone" and a "/tv" store to an over typed about 10 s back. Result of one run: balls appeared 10,376 to 10,411 ms after the live store for a delay of 10,414 ms, phone and /tv at most 3 ms apart, none early.

## Not built yet

- The sheet that asks for the over, the chip, and the `/tv` page ("Pretend TV", `?delay=28`): these are web screens and wait for the UI stage.
- Wicket notifications (stretch).
