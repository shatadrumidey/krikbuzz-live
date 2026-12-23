# Decisions

One line per choice: picked / rejected / why.

- 23 Dec: Windows-native dev. Picked native Node + Docker Desktop; rejected WSL2 (project already on E:, extra setup); the Claude stop hook is a Node script, not bash + jq.
- 23 Dec: `since=0` returns from the first ball of the previous run. Picked that; rejected "all balls ever" (grows without limit on an endless match) and "current run only" (a fresh fan sees an empty feed at run start). Organisers did not answer, so it is documented in the README.
- 23 Dec: overs start at 1. Picked 1 because the brief says "over 13" in plain fan terms; rejected 0-based.
- 23 Dec: GitHub Actions deploys over SSH with port 22 open, key-only. Picked that; rejected IP-restricted 22 (runner IPs change) and a pull-based updater (more moving parts for one machine).
- 23 Dec: seats are 0-9,999 for server 1 and 10,000-19,999 for server 2. Picked blocks of 10,000 so the per-ball byte array is 20 KB; rejected the plan's 20,000 offset (40 KB per ball).
- 23 Dec: offline PWA scorecard is built on the live-screen day, not last. It is the surest bonus and IndexedDB is already there.
- 23 Dec: TV Sync matches the over label against the last 120 s of the current run only, so the same label in the other innings is never chosen.
- 23 Dec: Gemini quota is shared. Picked: chat checks get Gemini first; the match factory uses Groq first and Gemini for what is left; both resume next day. Rejected a hard split (wastes quota).
- 23 Dec: schedule compressed from 7 days to 5 (23-27 Dec). No feature cut; hours extended.
- 23 Dec: signup ignores an extra `role` field (stripped, user is created as fan, 201). Picked that; rejected 400 on extra fields because a judge test that posts role:admin and checks user.role === fan would fail on a 400.
- 23 Dec: contract tests read TARGET_URL, not BASE_URL. Vitest overwrites process.env.BASE_URL with "/".
- 24 Dec: leaderboard is a SQL aggregate (cached 1 s per server), not Redis sorted sets. Picked SQL: one source of truth, ties broken by who scored earlier; rejected sorted sets (extra moving part, needs rebuild logic). Revisit if it is the bottleneck.
- 24 Dec: /simulate with no body only reports the live run; {"fresh":true} queues a new random run. Picked that so the judges' contract test can call it on the live site without restarting the match.
- 24 Dec: chat batches are the same for every fan on a server (8 messages + hidden count every 250 ms). The poster always sees their own message because the 201 response returns it; rejected per-fan batches (would stop sending one shared byte buffer).
- 24 Dec: chat links are refused with 422 (reason: links not allowed). Picked that over silently stripping, so fans know why.
- 24 Dec: AI moderation is built but switched off until a free key is added to .env (GROQ_API_KEY or GEMINI_API_KEY). The local word list alone decides until then. No AI service has been called.
- 24 Dec: the AI client enforces its own timeout by racing the call; a provider that ignores the abort signal can no longer hang chat (found by a test).
- 24 Dec: predictions are saved in batches (50 ms or 500 rows) with INSERT ... SELECT ... FOR SHARE. Picked it from the measured lock test (docs/LOCK-TEST.md); rejected check-then-insert (races) and FOR UPDATE per row (serial).
- 24 Dec: Ask the match never lets an AI write an answer. Tools read the balls; code fills slots in pre-written sentences; a checker rejects any sentence with a digit, number word, squad name or wrong slot. Picked over letting a model phrase the answer and then checking it; rejected because a check after the fact cannot prove a model invented nothing.
- 24 Dec: Ask routing is keyword rules first (English + Hinglish). Zero or several different matches go to an optional AI router that only returns {tool, args} JSON (off until a key is added), else a fixed "cannot answer" with 3 example questions.
- 24 Dec: names in a question are matched to the squad with at most one typo (names of 4+ letters). Two close matches trigger a "which player?" question instead of a guess.
- 24 Dec: each fact carries its ball numbers and a calc name; the shared factAddsUp lets the phone re-add them (Receipts). Answers are cached by question + latest ball number, and limited to 6 questions a minute per user.
- 24 Dec: every ball gets its commentary from the built-in line library (388 hand-checked lines, 47 situation pools) the moment it is bowled; the line is saved in the same transaction as the ball and published right after. Picked over AI-written lines per ball (cost, delay, risk). Extra AI lines can be added later through the line_library table; the built-in lines work with no key.
- 24 Dec: a line pool is chosen from most specific to general (flags, result.shot.phase, result.shot, result). A template is not reused within 40 balls (measured repeats under 0.1%).
- 24 Dec: commentary rules are enforced by a checker shared with Ask (digits, number words, squad names), plus shot, zone, boundary, wicket-kind, milestone and winning words that do not fit the pool. Rejected a looser "no digits only" check because lines like "pulls it" on a cover drive would read wrong.
- 24 Dec: a fan who joins gets the lines for the last two balls right after the missed balls, in the same step as going live, so no line can slip between.
- 24 Dec: planned matches are played by the engine in private and stored in planned_matches/planned_balls, which no server code reads (a test greps for it). The worker copies a ball into balls only at the moment it is bowled; a played ball is checked against the plan.
- 24 Dec: a planned match is used only if a fan opened the page in the last five minutes (the server sets a 5-minute Redis key when someone joins). Otherwise the match is random with a seed from the OS secure random source, never logged or sent. Admin "fresh" always starts a random match.
- 24 Dec: when all planned matches are used they all become unused again; one picked after that is a repeat (used_at already set), its run gets is_repeat = 1, and scope=all leaderboards skip it. Added match_runs.planned_id (migration 0001) to resume a planned run after a restart.
- 24 Dec: AI work (library lines, per-ball planned lines) lives in `pnpm factory`, prints an estimate first and needs --yes, saves after every call, and stops after 3 empty answers (daily limit). Lines are stored as templates and filled at bowl time; a line that fails the checker or lacks a slot falls back to the built-in library, so every ball always has a line.
- 24 Dec: DB tests (*.db.test.ts) are skipped by `pnpm check` to keep it under 30 s and run with `pnpm test:db`. Rejected: leaving them in check (48 s on this laptop).
- 24 Dec: Redis can fail without anyone noticing: the server no longer waits for Redis to subscribe at start-up, and the worker's Redis client has no offline queue, so a publish fails at once and the ball loop never stalls. Rejected waiting/retrying inside the ball loop: a stalled publish would slow the 2.5 s cadence for every fan.
- 24 Dec: the Redis-drop test checks that a gap is repaired by the next message (not only by the 3 s poll), because the poll alone would hide a broken gap fill (found by removing the gap fill and watching the first version of the test still pass).
- 24 Dec: the Redis outage drill is a script (pnpm drill:redis) and not part of pnpm check, because it stops a container and takes about a minute.
