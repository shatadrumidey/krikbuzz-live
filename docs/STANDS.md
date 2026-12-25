# The Stands

`/stands` shows a stadium from above with one dot per seat. Each ball sends a wave of light round it as the ball reaches each fan. It is built first as playback of a **recorded run**; live mode (browsers reporting `seen`, the collector, the admin "Stop server 2" button) is not built yet, as the plan says.

## What you see

- Dim dot: waiting for the ball. Light dot: received, lit at its real delay times 10 ("each wave is shown at 10x slow motion"; the real wave takes about a tenth of a second).
- Very dark dot: the fan was offline for this ball and got it later by catching up ("reconnecting"). Red dot: the ball never arrived ("balls lost"; the colour is an open question, see DECISIONS). Faint dot: empty seat.
- Server 1's seats fill the left half, server 2's the right half. Seats fill rings outward from the pitch, lowest seat first, so a wave sweeps from the pitch outwards.
- Numbers under the picture (fans connected, reconnecting, slowest 1 in 100, balls lost) are worked out from the same bytes that are drawn, and the same sentence is read out to screen readers. "Reduced motion" shows every seat in its final state at once.
- The recorded run loops. Pause, play and a ball slider are below. `?ball=N&ms=M` freezes the page at ball N and M ms into its wave (used for the screenshots). `?perf` prints frame cost.

## The run file

`apps/web/public/stands/run.json`, validated with Zod (`packages/shared/src/stands.ts`). Per ball, one byte per seat: `0` empty, `1..253` delay in 8 ms steps, `254` arrived later (caught up), `255` never arrived. Seats are stored by half (`half * perHalf + seat % 10,000`), so a run of 1,000 fans fills the stadium as fully as one of 10,000. The run starts at the first ball anyone got live, because a new fan first catches up on the whole previous run and that is not a wave.

Make one: `pnpm crowd --url http://localhost:3001,http://localhost:3002 --fans 1000 --mode uniform --minutes 3 --start --record runs/my-run.json`, then copy it (after `trimToLive`, which `--record` already applies) to `apps/web/public/stands/run.json`.

## The run that ships now

Recorded 25 Dec 2026 on a laptop: 1,000 simulated fans, two local servers (seats 0-9,999 and 10,000-19,999), match `lab`, 3 minutes, 73 balls. Server 2 was stopped about 75 s in and started again 10 s later. Result of that run: 0 missing, 0 repeated, 0 out of order, 500 reconnects, delay p99 145 ms. Only one ball shows the outage (286 seats reconnecting), because the crowd tool moves a fan to the other server as soon as its own server closes, as a load balancer would, and the fans were back within about 2 s.

This is **not** the 10,000-fan run on Azure machines (P23). That run replaces this file.

## Evidence

- Screenshots in `docs/img`: `stands-wave.png` (during a wave, ball 13, 450 ms in), `stands-after-stop.png` (ball 29, when server 2 had gone: 714 connected, 286 reconnecting, 0 lost), `stands-phone.png` (390 px wide), `stands-reduced-motion.png`.
- Speed: a synthetic file of 20,000 seats (made only for this test and not kept) in headless Edge with software drawing: 0.09 ms average per frame, worst frame 11 to 15 ms (the moment a new ball repaints every seat). About 60 frames a second. This is not a phone; it is a laptop with the graphics card switched off.
- Size: the page is its own chunk, 27 KB compressed, loaded only on `/stands`. The first page is 69 KB compressed (limit 170 KB).
