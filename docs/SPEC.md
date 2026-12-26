# Krikbuzz Live: specification

This is the contract between the code, the tests and the AI tools. If code and spec disagree, stop and decide which is right, then fix the other.

## 1. Words
- match: a room fans join. Ids: `demo` (always live), `lab` (load tests).
- run: one full T20 inside a looping match. `runId` is an integer that grows.
- seq: integer per match. Goes up by 1 for every ball. Never resets, not even when a new run starts. First ball is 1.
- over: starts at 1. The over in a ball and in a prediction is the same number.
- overLabel: what fans see. "11.3" is the 3rd legal ball of over 12 (overs shown are completed overs . legal balls). A wide or no-ball keeps the label of the legal balls so far in that over.
- innings: 1 or 2.

## 2. HTTP API (JSON, errors are `{ "error": { "code", "message" } }`)
| Route | Success | Errors |
|---|---|---|
| GET /api/health | 200 `{ "status": "ok" }` | |
| POST /api/auth/signup `{email,password,name}` | 201 `{ token, user }` | 400, 409 |
| POST /api/auth/login `{email,password}` | 200 `{ token, user }` | 400, 401, 429 |
| GET /api/matches | 200 `{ matches }` | |
| GET /api/matches/:id/balls?since=N | 200 `{ balls }` | 404 |
| POST /api/matches/:id/predictions `{innings,over,bucket}` | 201 `{ prediction }` | 400, 401, 404, 409 (`locked`/`duplicate`/`not_open`) |
| GET /api/matches/:id/predictions/me | 200 `{ predictions }` | 401 |
| GET /api/matches/:id/leaderboard?scope=all or run | 200 `{ leaders }` | 404 |
| GET /api/matches/:id/chat | 200 `{ messages }` (last 50) | 404 |
| POST /api/matches/:id/chat `{text}` | 201 `{ message }` | 400, 401, 422 blocked, 429 |
| POST /api/matches/:id/ask `{question}` | 200 `{ answer, facts }` | 400, 401, 429 |
| POST /api/matches/:id/simulate | 202 `{ runId }`, or 200 if already live | 401, 403 |
| GET /api/push/key | 200 `{ key }` (null when wicket alerts are off) | |
| POST /api/matches/:id/push `{endpoint,keys:{p256dh,auth}}` | 201 `{ subscribed: true }` (5 devices per user; only browsers' push services) | 400, 401, 404 |
| POST /api/matches/:id/push/remove `{endpoint}` | 200 `{ subscribed: false }` | 400, 401, 404 |

- user is `{ id, email, name, role }`. role is "fan" or "admin".
- bucket is exactly "0-5", "6-10" or "11+".
- balls with since > 0: every ball with seq > since, in order, no limit.
- balls with since = 0 or missing: a new fan. Start at the first ball of the previous run (or the first ball ever if there is no previous run). Same rule on the WebSocket. **Decision:** the organisers did not answer, so this bounded rule is ours; it is documented in the README.
- leaderboard default scope is all.
- Bearer token auth: `Authorization: Bearer <token>`.

## 3. WebSocket: /ws?matchId=<id>&since=<seq>

Server to client:

- `{ type:"welcome", server, seat, seatKey, latestSeq, serverTime }`
  A returning client may add `&seatKey=...` to keep its seat on any server.
- Ball (section 4), type "ball". Only balls carry a field named seq.
- `{ type:"commentary", ballSeq, text }`
- `{ type:"over_result", runId, innings, over, runs, bucket }`
- `{ type:"leaderboard", leaders }`  once per over at most
- `{ type:"chat_batch", messages, hidden }`  every 250 ms at most, 8 messages at most
- `{ type:"summary", runId, innings, highlights }`
- `{ type:"recap", runId, innings, over, audioUrl, durationMs, transcript, at }`
- `{ type:"pong", t, serverTime }`

Client to server:

- `{ type:"ping", t }`
- `{ type:"seen", ballSeq, ms }`  for The Stands, may be ignored

Order on connect: welcome, then missed balls in order, then live balls. No gap, no repeat, no reordering.

## 4. Ball
```ts
type Ball = {
  type: "ball"; matchId: string; seq: number; runId: number;
  innings: 1 | 2; over: number; ballInOver: number; overLabel: string;
  legal: boolean; striker: string; nonStriker: string; bowler: string;
  runsBat: number; extras: number;
  extraType: null | "wide" | "noball" | "bye" | "legbye";
  wicket: null | { kind: "bowled"|"caught"|"lbw"|"runout"|"stumped"; out: string; fielder?: string };
  shot: Shot; zone: Zone; speedKph: number;
  overEnd: boolean; inningsEnd: boolean; runEnd: boolean;
  score: { runs: number; wickets: number; legalBalls: number; target: number | null };
  bowledAt: string; // ISO time, set when the ball is saved
};
```
Shot and Zone are closed lists in packages/shared.

## 5. Tables
- users(id, email unique, password_hash, name, role)
- match_runs(match_id, run_id, status, started_at), pk(match_id, run_id)
- balls(match_id, seq, run_id, innings, over, payload jsonb, bowled_at), pk(match_id, seq)
- overs(id, match_id, run_id, innings, over, status open|locked|scored|void, runs), unique(match_id, run_id, innings, over)
- predictions(id, user_id, over_id, bucket, points, created_at), unique(user_id, over_id)
- chat_messages(id, match_id, user_id, text, status ok|blocked, created_at)
- commentary(match_id, ball_seq, text, source planned|library), pk(match_id, ball_seq)
- line_library(id, situation, template), index(situation)
- ai_calls(day, provider, model, purpose, calls), pk(day, model, purpose)
- planned_matches(id, seed, status unused|used, used_at): never readable by a route
- planned_balls(match_id, n, payload, line), pk(match_id, n): same rule
- radio_clips(match_id, innings, over, file, duration_ms, transcript, check_result)
- push_subscriptions(endpoint pk, user_id, match_id, p256dh, auth, created_at)

## 6. Rules
- A ball every 2500 ms with no pause between overs, innings or runs.
- Save the ball, then publish it. Never the other way round.
- The first ball of an over and overs.status = locked are one transaction.
- Only the next over is open. While over 20 of innings 1 is live, over 1 of innings 2 is open. When a run is created, its over 1 is open.
- Points: right bucket 10, neighbour 3, else 0. Neighbours: 0-5 with 6-10, 6-10 with both, 11+ with 6-10. Over runs include extras.
- Over cut short: score the runs made. Over never bowled: void, no points.
- Chat: 5 per 10 s sliding window per user, shared by both servers. Blocked messages count towards the limit.
- AI text never contains a digit, a number word or a player name. It uses slots. Code fills slots. Slots print their own unit.
- No AI call is ever awaited on the path that saves or sends a ball.
- Commentary and radio are written and checked in advance. Live AI calls exist only for Ask routing and unsure chat messages.
- Free AI plans only, no card. Count calls per model per day. When a quota is used up, fall back to rules, sentences and the word list.
- Nothing public reveals a planned ball before it is bowled: no route, field, file name or log.

## 7. Limits
- One server holds 10,000 fans. 99 in 100 balls arrive within 1 s.
- First page load under 170 KB of compressed JavaScript.
- Disconnect a client that is more than 1 MB behind.

## 8. Decisions that changed the plan (see DECISIONS.md)
- Seats: server 1 owns 0-9,999, server 2 owns 10,000-19,999.
- TV Sync matches an over label to the latest ball with that label inside the last 120 s of the current run, so the same label in the other innings is not picked by mistake.
