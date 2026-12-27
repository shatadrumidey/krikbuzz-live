# Krikbuzz Live

**Try it:** https://krikbuzz-live.indiasouthcentral.cloudapp.azure.com

**Test login (fan):** `demo.fan@krikbuzz.test` / `krikbuzz-demo-fan` (or sign up with any email)

<img width="948" height="477" alt="image" src="https://github.com/user-attachments/assets/4e4be3c8-0613-4753-80a7-d4e6dbebf28c" />

Okay, imagine it's a big match. You're on the bus, so no TV. You've got your phone, and you want to
feel the game. Not just a score that refreshes now and then. You want the ball to land on your screen
as it's bowled, a line that tells you what happened, and somewhere to shout about it with other fans.

Now imagine the bus goes into a tunnel. The signal dies. When you come out, what usually happens?
You're staring at an old score, or you've silently missed a wicket. In my app you come out and it says,
in effect, "you missed 14 balls, 23 runs, 1 wicket", and every one of those balls is there.

Now imagine the other case. You're at home watching the match on a stream that is 30 seconds
behind real life. Your friend's score app buzzes "WICKET!" while your TV still shows the bowler
running up. Ruined. My app can wait for your TV.

And imagine asking, "bhai, who has scored the most?" and getting an answer you can tap on to see
the exact balls it was counted from.

That's Krikbuzz Live. A computer plays T20 matches non-stop, ball after ball, with invented teams
(Patna Pythons and Mumbai Monsoons). Everyone watching gets each ball, commentary, a prediction
game, chat and a question box. The cricket is pretend. The problem of getting it to lots of phones,
correctly and on time, is completely real.

<img width="939" height="473" alt="image" src="https://github.com/user-attachments/assets/8e4c13df-9c5a-436c-9261-2382e7de1184" />

A live cricket match on your phone. A computer plays T20 matches non-stop, and everyone watching sees each ball as it happens, predicts the next over, chats and asks questions about the match.

The teams and players are invented.

## The interesting parts

| Feature | What it means for a fan |
|---|---|
| **TV Sync** | Watching on TV too? The app can wait for your TV, so your phone does not spoil the wicket. |
| **Catch up after losing signal** | Go through a tunnel, come back, and every ball you missed is filled in. None lost, none twice. |
| **Ask the match** | Ask "who has the most runs?" by typing or speaking, in English or Hinglish. Numbers come from the real balls, never from an AI's guess. |
| **The Stands** (`/stands`) | A stadium where each dot is a fan. Watch each ball ripple round it, and see what happens when a server is stopped. This is a recorded test run. |
| **Radio** | Two voices talk through each over. Tap the radio button to listen. |
| **Wicket alerts** | A notification when a wicket falls, even with the app in the background. |
| **Works offline** | After one visit, the scorecard opens with no internet. |

![The Stands](docs/img/stands-wave.png)

## Everything else

- Live score, ball-by-ball feed, scorecard and a short line of commentary for each ball.
- An animated ground that shows where the ball went.
- **Predict** the next over's runs (`0-5`, `6-10` or `11+`) and climb the leaderboard. Right is 10 points, close is 3.
- **Fan chat**, with abusive messages blocked.
- Highlights at the end of each innings.

To try TV Sync without a TV, open `/pretend-tv` on a second screen: it shows the match late, like a broadcast.

Wicket alerts are in the menu under **Settings**, after signing in. They pause while TV Sync is on, so they never get ahead of your TV. An iPhone needs iOS 16.4 or later and the site added to the home screen.

And if you wanna ask in hinglish:

<img width="287" height="149" alt="image" src="https://github.com/user-attachments/assets/64818b2b-0eeb-4925-9f5f-d3a498c4170f" />

## Feature status

| Feature | Status |
|---|---|
| Sign up, log in, fan and admin roles | Working |
| Live feed, scorecard, replay of missed balls | Working |
| Predictions and leaderboard | Working |
| Chat with rate limit and moderation | Working |
| Commentary, summaries, Ask | Working |
| TV Sync, offline scorecard, radio, wicket alerts, voice questions | Working |
| The Stands | Playback of a recorded run. A live version is not built |
| 10,000-fan load test | Not run. Tested with 5,000 on a laptop and 50 on the live site |
## What was used for what

| Software | Used for |
|---|---|
| TypeScript | All the app code |
| React, Vite, Tailwind CSS | The web app |
| Node.js, Fastify, ws | The server and the live connection (WebSocket) |
| PostgreSQL, Drizzle | Storing users, balls, predictions and chat |
| Redis | Passing each ball between the two servers |
| Argon2, jose | Password hashing and sign-in tokens |
| Zod | Checking everything that comes from outside |
| web-push | Wicket alerts |
| Vitest, fast-check | Tests |
| Docker, Caddy, Azure | Hosting with HTTPS |
| GitHub Actions | Checks and deploys on every push |
| Figma Make | The visual design |
| Groq, Gradium | AI text and voices (below) |

## AI usage log

**AI inside the app.** No model was trained for this project; it uses hosted models.

| Where | What | When it runs |
|---|---|---|
| Commentary and innings summaries | Groq `openai/gpt-oss-120b` | Written in advance, checked, then saved in the repo |
| Ask | Groq `openai/gpt-oss-20b` | Only when the keyword rules are unsure, and only to choose which lookup to run |
| Chat moderation | Groq (Gemini as an optional backup) | Only when the word list is unsure |
| Radio voices | Gradium text-to-speech, checked with its speech-to-text | In advance |
| Voice questions | The browser's own speech recognition | When you tap the microphone |

**AI used to build it.** The code, tests and documents were written with Claude Code, following the rules in [CLAUDE.md](CLAUDE.md) and [docs/SPEC.md](docs/SPEC.md). Choices made along the way are logged in [docs/DECISIONS.md](docs/DECISIONS.md). The design was made in Figma Make.

## Run it yourself

Needs Node 24, pnpm and Docker Desktop. Works in PowerShell or Git Bash.

```
pnpm install
cp .env.example .env      # set JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD; other keys are optional
docker compose up -d      # Postgres and Redis
pnpm db:migrate
pnpm dev                  # http://localhost:5173
```

The admin account is the `ADMIN_EMAIL` and `ADMIN_PASSWORD` you set. Every setting is listed in [.env.example](.env.example).

| Command | What it does |
|---|---|
| `pnpm check` | types, lint and unit tests |
| `pnpm contract` | tests of the required API; `TARGET_URL` picks the laptop or the live link |
| `pnpm crowd` | simulated fans that check every ball they receive |
| `pnpm drill:redis` | stops Redis for 20 s and checks that no ball is lost |

## How it works

[ARCHITECTURE.md](ARCHITECTURE.md) has the diagram, the data model, the trade-offs, how missed balls are sent again, how the AI is stopped from inventing numbers, and what would break first with 100,000 fans.
