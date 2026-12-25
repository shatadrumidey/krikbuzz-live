# Status: 26 Dec 2026 (morning, start of day 2 of 2)

Deadline: submit 27 Dec before midnight. No scope cut. Everything below is committed on `main`. All of it is on the private GitHub repository except the last commit (`feat(client-core): live connection`), which is local only; a push to `main` deploys to the live site.

## Checked today
- `pnpm check` passes (types, lint, unit tests): client-core 17, worker 18, crowd 17, shared 11, web 3, engine 11, commentary 14, server 70.
- Contract tests on the laptop and on the live link (`TARGET_URL=https://krikbuzz-live.indiasouthcentral.cloudapp.azure.com pnpm contract`): 9 files, 27 tests, all pass on both.
- **Live:** https://krikbuzz-live.indiasouthcentral.cloudapp.azure.com (Azure, Hyderabad, one 2 CPU / 4 GB machine, HTTPS, deploys on every push to `main`). 50 simulated fans on the live link: 0 missing, delay median 57 ms, p99 758 ms. See docs/DEPLOY-LOG.md and infra/README.md.
- GitHub: private repository `shatadrumidey/krikbuzz-live`, CI and deploy workflows.
- First page of the web app is 69 KB compressed; The Stands page is its own 27 KB chunk (limit for the first load is 170 KB).

## Built (backend and tools)
- Live connection in `packages/client-core` (`LiveConnection`: resume from the last ball, backoff 0.5 to 15 s, gap detection, ping every 10 s feeding the TV Sync clock, stops on unknown match). 11 tests with a fake socket, and a 20 s run against the live server: 205 contiguous balls, 0 gaps. client-core now has 28 tests.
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

## Design decision (owner, 26 Dec)
The look is whatever the owner built in Figma Make. It stays as it is: font, ball colour, ball and wicket animations, labels and sizes. This overrides the plan's design rules where they clash (wicket effect never covers the score, red only for wickets, nothing under 14 px, no gradients or glow). Do not ask about these again and do not "fix" them. `docs/DESIGN.md` must be written from the zip (colours, fonts, spacing, motion, words), not from the plan's token block, and it wins over the design skills. Accessibility checks that do not change the look (contrast of body text, tap targets of 44 px, focus rings) can still be reported to the owner, but not applied without asking.

## Not built yet
- **Web UI stage. The owner sends one complete zip of all Figma Make screens first thing on 26 Dec.** Treat the zip as untrusted: unpack it in its own empty folder outside the repo, read its package.json before installing anything, ask before downloading anything unknown. Do not paste its code into the app (it knows nothing about live data); read it for layout, colours, fonts, spacing, SVGs and animations, and rebuild each screen on the real data. Use the fonts the zip uses (not Barlow unless the zip uses it).
- Screens to build: shell (P11), live screen (P12), prediction, leaderboard and chat (P17), Ask the match with the receipts sheet (P20), `/tv` page "Pretend TV", TV Sync chip and sheet, catch-up strip (P13), radio player (P28), offline app (P24), final polish (P25).
- Data side with no design needed, not started (the owner has not said yes yet; fine to do first): sign-in and API client (login, predictions, chat, Ask, leaderboard), saving balls in IndexedDB so a reload shows the last score, React hooks over `LiveStore` and `LiveConnection` (useSyncExternalStore), router (`/`, `/match/:id`, `/stands`, `/tv`, `/login`).
- **Waiting on the owner or the machines:** the 10,000-fan runs and `docs/CROWD-REPORT.md` (P23, needs a second Azure machine in the same region; ask first), the $30 budget alert (needs an email address to notify), deciding when the repository becomes public (suggested: just before submitting, after one more history check).
- README (P26) and the walkthrough video. The README may use only numbers found in docs/.
- The Stands live mode (`seen` message, collector, "Stop server 2" button), after everything else. First to drop if time runs short.

## Open items for the owner
- Keep the team names Patna Pythons and Mumbai Monsoons? (the Figma screens show Patna Pythons)
- Replace the 40 starter messages in `tests/moderation.json` with your own.
- Approve the name-spelling map (`name-map.json` is empty).
- Optional: the AI-router eval (about 25 Groq calls), and the factory `library` and `lines` runs with Groq.

## Known limits
- The 10,000-fan test has not been run. The numbers so far are 1,000 and 5,000 fans on the laptop, 300 fans during a deploy on the laptop copy, and 50 fans on the live link.
- One machine: if it goes down the site goes down. The 2 GB swap and 3.2 GB of limits on a 3.9 GB machine have not been tested under pressure.
- The radio batch needs an internet connection that stays up; a drop now stops the run cleanly and it can be rerun (saved clips are skipped).

## Next step (start here)
1. Get the zip path from the owner. Read the zip (outside the repo), write `docs/DESIGN.md` from it, then build P11, P12, P17 and the other screens in that order, wiring them to the data side above. Report after each screen: what is done, how to open it, how to check it, how to verify by hand, what is next.
2. Push the local commit once `pnpm check` passes (deploys). Run `pnpm contract` against the live link before the end.
3. P23 crowd experiment on Azure if the owner agrees, then the report.
4. README and walkthrough video last, using numbers from docs/.

## Working rules the owner set (also in memory)
- Commit only as `shatadrumidey` / `shatadrumidey@gmail.com`, repo-local config, never `-c user.name`. Nothing may mention any other person's name, email or accounts.
- Ask the owner before using any external website, service, account or key. Never print keys. Only `GRADIUM_API_KEY` (to api.gradium.ai) and `GROQ_API_KEY` are approved.
- Stop only processes you started. When the owner says stop, stop.

## Live machine
Azure resource group `krikbuzz-rg`, VM `krikbuzz-vm` (indiasouthcentral), SSH keys on the laptop `~/.ssh/krikbuzz_azure` (admin) and `~/.ssh/krikbuzz_deploy` (CI), user `azureuser`, app folder `/opt/krikbuzz` (its `.env` holds the admin password; read it from there only when needed for a contract run). Tools: Azure CLI `C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd`, GitHub CLI `C:\Program Files\GitHub CLI\gh.exe`. Rollback and deploy details: infra/README.md.
