# Status: 25 Dec 2026 (evening)

Deadline: submit 27 Dec before midnight. No scope cut. Everything below is committed on `main` and pushed to the private repository.

## Checked today
- `pnpm check` passes (types, lint, unit tests): client-core 17, worker 18, crowd 17, shared 11, web 3, engine 11, commentary 14, server 70.
- Contract tests on the laptop and on the live link (`TARGET_URL=https://krikbuzz-live.indiasouthcentral.cloudapp.azure.com pnpm contract`): 9 files, 27 tests, all pass on both.
- **Live:** https://krikbuzz-live.indiasouthcentral.cloudapp.azure.com (Azure, Hyderabad, one 2 CPU / 4 GB machine, HTTPS, deploys on every push to `main`). 50 simulated fans on the live link: 0 missing, delay median 57 ms, p99 758 ms. See docs/DEPLOY-LOG.md and infra/README.md.
- GitHub: private repository `shatadrumidey/krikbuzz-live`, CI and deploy workflows.
- First page of the web app is 69 KB compressed; The Stands page is its own 27 KB chunk (limit for the first load is 170 KB).

## Built (backend and tools)
- Match engine, replay, simulator and the worker with leader election (P5 to P7).
- Live hub, replay, two servers with Redis, Redis-drop test (P8, P9). See docs/REALTIME.md.
- The crowd tool with all seven fan types, pre-made users, a self-check on its own event loop, `--record` and `--stay` (P10, P23 first step). Local runs of 1,000 and 5,000 fans passed. See docs/CROWD.md.
- Lock experiment and the prediction path (P14, P15). See docs/LOCK-TEST.md.
- Chat with moderation (P16).
- Ask the match: slots, checker, rules-only answers (P18) and the 60-question test (P21): 40 correct, 20 correctly refused, 0 wrong numbers, 0 AI calls. See docs/EVAL.md.
- Commentary, line library and match factory (P19).
- TV Sync and the catch-up strip logic (P13). See docs/TVSYNC.md.
- Radio clips (P27): over clips and the 90-second innings show, each listened to by speech-to-text before it is kept. All 30 matches done: 1,210 clips with audio (1,144 right the first time), 7 left as text only, now on the live server. See docs/VOICE-CHECK.md.
- The Stands playback (P22): recorded 1,000-fan run with a 15 s server outage, amber for missed seats. See docs/STANDS.md. Live mode comes last.

## Not built yet
- **Web UI stage, waiting on the owner's decisions on the look:** shell and design tokens (P11), live screen (P12), prediction, leaderboard and chat screens (P17), `/tv` page, TV Sync sheet, catch-up strip, receipts bottom sheet (P20), radio player (P28), offline app (P24), final polish (P25). `docs/DESIGN.md` does not exist yet.
- **Waiting on the owner or the machines:** the 10,000-fan runs and `docs/CROWD-REPORT.md` (P23, needs a second Azure machine; ask first), the $30 budget alert (needs an email address to notify), deciding when the repository becomes public.
- README (P26) and the walkthrough video. The README may use only numbers found in docs/.
- The Stands live mode (`seen` message, collector, "Stop server 2" button), after everything else.

## Open items for the owner
- Keep the team names Patna Pythons and Mumbai Monsoons?
- Replace the 40 starter messages in `tests/moderation.json` with your own.
- Approve the name-spelling map (`name-map.json` is empty).
- Optional: the AI-router eval (about 25 Groq calls), and the factory `library` and `lines` runs with Groq.

## Known limits
- The 10,000-fan test has not been run. The numbers so far are 1,000 and 5,000 fans on the laptop, 300 fans during a deploy on the laptop copy, and 50 fans on the live link.
- One machine: if it goes down the site goes down. The 2 GB swap and 3.2 GB of limits on a 3.9 GB machine have not been tested under pressure.
- The radio batch needs an internet connection that stays up; a drop now stops the run cleanly and it can be rerun (saved clips are skipped).

## Next step (start here)
1. Owner decides the look (UI stage), then build P11, P12, P17 and the other screens in that order.
2. P23 crowd experiment on Azure (second machine in the same region), then the report.
3. README and walkthrough video last, using numbers from docs/.
