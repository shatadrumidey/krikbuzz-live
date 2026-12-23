# Status: end of 23 Dec 2026

Deadline: submit 27 Dec before midnight. No scope cut.

## Done (committed)
- Workspace: pnpm, TypeScript strict, Docker Compose (Postgres + Redis), CI check workflow.
- docs/SPEC.md, CLAUDE.md, docs/DECISIONS.md, Claude stop hook (Node, Windows-safe).
- packages/shared: Zod schemas for balls, routes, WebSocket messages, points rules.
- Database schema and migration for every table in SPEC section 5.
- Contract tests for every route in the brief (tests/contract). Run with `TARGET_URL` (not `BASE_URL`).
- Auth: Argon2id, 24 h token, deny-by-default routes, admin from env, role ignored at sign-up. Auth and health contract tests pass (7/7).
- Engine (packages/engine): seeded T20 rules, `scorecard(balls)`, `replay`, 1,000-match property tests. 11/11 pass. First innings average is about 159, with 6.7 wickets.

## Done but NOT committed (the commit was stopped)
- packages/db (schema moved out of apps/server).
- apps/worker: bowls `demo` every 2.5 s, saves the ball, locks the over in the same transaction, then publishes to Redis. Postgres advisory-lock leader election.
- apps/server realtime: `MatchFeed` (last 1,000 balls, gap fill, 3 s poll), `Hub` (join, read, drain-queue order, seats, backpressure, heartbeat), `GET /api/matches`, `GET /api/matches/:id/balls`.
- Hub unit tests, 10/10 pass. They include a test that shows the wrong join order losing a ball.
- Contract tests balls, realtime and replay passed 8/8 against a local server and worker. The p50/p99 latency numbers were not captured.

## Failing (not built yet)
- simulate route (401/403/200-202): contract `simulate.test.ts`
- predictions, leaderboard, scoring: `predictions.test.ts`
- chat, rate limit, moderation: `chat.test.ts`
- ask the match: `ask.test.ts`
- Not started: commentary, line library, planned matches, Radio, TV Sync, web UI, Stands, crowd tool, offline PWA, Azure deploy, README, video.

## Needs attention
- Git identity for this repo: shatadrumidey / shatadrumidey@gmail.com, set locally (this repo only). All 4 local commits are authored and committed by this identity. Nothing has been pushed.
- A local server and worker may still be running from this session, plus Docker containers. Stop them if the ports are needed.
- Minimum-worry items still open: `pnpm check` has no lint step yet. `docker-compose.prod.yml`, Caddy and the CI deploy do not exist.

## Next step (start here)
1. Commit the uncommitted work above, then run `pnpm check`.
2. Build `POST /api/matches/:id/simulate` (admin only). A pending `match_runs` row is already how the worker starts a fresh or `lab` run.
3. Predictions with batched 50 ms inserts and `FOR SHARE`, plus the lock-test script (P14, P15). Then chat (P16) and Ask (P18).
4. Then: Redis drop test and second server (P9), crowd tool v1 (P10), web UI.
5. Create the Azure VM early tomorrow. Quota and region problems are slow to fix.
