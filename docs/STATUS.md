# Status: 25 Dec 2026

Deadline: submit 27 Dec before midnight. No scope cut. Everything below is committed on `main`; nothing has been pushed anywhere.

## Checked today
- `pnpm check` passes (types, lint, unit tests): client-core 17, worker 18, crowd 15, shared 11, web 3, engine 11, commentary 14, server 65.
- Contract tests on the laptop (`TARGET_URL=http://localhost:3001 pnpm contract`): 9 files, 27 tests, all pass. They have **not** been run on a live link, because there is no deployment yet.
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
- Radio clips (P27): over clips and the 90-second innings show, each listened to by speech-to-text before it is kept. The 30-match batch is still running (1,002 clips with audio across 25 of 30 matches at the last check). See docs/VOICE-CHECK.md.
- The Stands playback (P22): recorded 1,000-fan run with a 15 s server outage, amber for missed seats. See docs/STANDS.md. Live mode comes last.

## Not built yet
- **Web UI stage, waiting on the owner's decisions on the look:** shell and design tokens (P11), live screen (P12), prediction, leaderboard and chat screens (P17), `/tv` page, TV Sync sheet, catch-up strip, receipts bottom sheet (P20), radio player (P28), offline app (P24), final polish (P25). `docs/DESIGN.md` does not exist yet.
- **Azure and GitHub, waiting on the owner:** deploy (P4), the 10,000-fan runs and `docs/CROWD-REPORT.md` (P23), contract tests on the live link, CI service containers.
- README (P26) and the walkthrough video. The README may use only numbers found in docs/.
- The Stands live mode (`seen` message, collector, "Stop server 2" button), after everything else.

## Open items for the owner
- Keep the team names Patna Pythons and Mumbai Monsoons?
- Replace the 40 starter messages in `tests/moderation.json` with your own.
- Approve the name-spelling map (`name-map.json` is empty).
- Optional: the AI-router eval (about 25 Groq calls), and the factory `library` and `lines` runs with Groq.

## Known limits
- Local numbers only: one laptop, Docker Postgres and Redis, no network between the parts.
- The radio batch needs an internet connection that stays up; a drop now stops the run cleanly and it can be rerun (saved clips are skipped).

## Next step (start here)
1. Owner decides the look (UI stage), then build P11, P12, P17 and the other screens in that order.
2. Owner says when and where to deploy (Azure), then P4, the contract tests on the live link, and P23.
3. README and walkthrough video last, using numbers from docs/.
