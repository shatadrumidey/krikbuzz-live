# The Stands

`/stands` shows a stadium from above with one dot per seat. Each ball sends a wave of light round it as the ball reaches each fan. It is built first as playback of a **recorded run**; live mode (browsers reporting `seen`, the collector, the admin "Stop server 2" button) is not built yet, as the plan says.

## What you see

- Dim dot: waiting for the ball. Light dot: received, lit at its real delay times 10 ("each wave is shown at 10x slow motion"; the real wave takes about a tenth of a second).
- Very dark dot: the fan was offline for this ball and got it later by catching up ("reconnecting"). Amber dot: the ball never arrived ("balls lost"; amber, not red, because red is kept for wickets). The shipped run has none, because every fan caught up after the outage. Faint dot: empty seat.
- Server 1's seats fill the left half, server 2's the right half. Seats fill rings outward from the pitch, lowest seat first, so a wave sweeps from the pitch outwards.
- Numbers under the picture (fans connected, reconnecting, slowest 1 in 100, balls lost) are worked out from the same bytes that are drawn, and the same sentence is read out to screen readers. "Reduced motion" shows every seat in its final state at once.
- The recorded run loops. Pause, play and a ball slider are below. `?ball=N&ms=M` freezes the page at ball N and M ms into its wave (used for the screenshots). `?perf` prints frame cost.

## The run file

`apps/web/public/stands/run.json`, validated with Zod (`packages/shared/src/stands.ts`). Per ball, one byte per seat: `0` empty, `1..253` delay in 8 ms steps, `254` arrived later (caught up), `255` never arrived. Seats are stored by half (`half * perHalf + seat % 10,000`), so a run of 1,000 fans fills the stadium as fully as one of 10,000. The run starts at the first ball anyone got live, because a new fan first catches up on the whole previous run and that is not a wave.

Make one: `pnpm crowd --url http://localhost:3001,http://localhost:3002 --fans 1000 --mode uniform --minutes 3 --start --stay --record runs/my-run.json`, stop server 2 about a minute in and start it again about 15 s later, then copy the file (`--record` already trims the start) to `apps/web/public/stands/run.json`. Without `--stay` a fan moves to the other server within about 2 s, so the outage is only one dark ball.

## The run that ships now

Recorded 25 Dec 2026 on a laptop: 1,000 simulated fans, two local servers (seats 0-9,999 and 10,000-19,999), match `lab`, 3 minutes. Run with `--stay`, so a fan whose server stopped kept trying that server. Server 2 was stopped about 68 s in and started again about 15 s later. Result of that run: 255,000 balls received, 0 missing, 0 repeated, 0 out of order, 500 reconnects, delay p99 140 ms. The file has 71 balls (it starts at the first ball most fans got live). Balls 23 to 32 show the outage: 500 seats connected and 500 reconnecting, then every fan has caught up and the stadium is lit again. This is the crowd setting that shows the outage best; with the default failover (a fan moves to the other server in about 2 s) only one ball goes dark.

This is **not** the 10,000-fan run on Azure machines (P23). That run replaces this file.

## Evidence

- Screenshots in `docs/img`: `stands-wave.png` (during a wave, ball 13, 450 ms in), `stands-after-stop.png` (ball 27, in the outage: 500 connected, 500 reconnecting, 0 lost), `stands-recovered.png` (ball 35, everyone caught up), `stands-phone.png` (390 px wide), `stands-reduced-motion.png`.
- Speed: a synthetic file of 20,000 seats (made only for this test and not kept) in headless Edge with software drawing: 0.09 ms average per frame, worst frame 11 to 15 ms (the moment a new ball repaints every seat). About 60 frames a second. This is not a phone; it is a laptop with the graphics card switched off.
- Size: the page is its own chunk, 27 KB compressed, loaded only on `/stands`. The first page is 69 KB compressed (limit 170 KB).
