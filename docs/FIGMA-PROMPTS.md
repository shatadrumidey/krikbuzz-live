# Figma Make prompts (from the plan)

Paste F1 into Figma Make first. Pick one direction and write one sentence on why in `docs/DECISIONS.md`. Then paste F2 (fill in the direction letter). Copy the chosen design into a Figma file so it can be read from here, and send the link. Do not copy Figma Make's code into the app.

## F1: three directions

```
Design the live screen of a cricket score app, phone size 390 x 844. Show three clearly different directions side by side.

Who and when: a fan in India, one hand, often outdoors, glancing for two seconds between other things. A new ball arrives every 2.5 seconds, so the screen changes constantly and must stay calm.

Must be visible without scrolling, in this order of importance:
1. Score 88/2, overs 11.3, run rate 7.65, team name Patna Pythons
2. This over: 1, 0, 4
3. Prediction card: "Runs in over 13?" with 0-5, 6-10, 11+ and a time bar
4. The latest two balls, each with one line of commentary
5. Tabs: Feed, Score, Chat, Ask

Direction A: the painted wooden scoreboard at an old ground, with number tiles that hang on hooks. Direction B: a scorer's ruled notebook, drawn with real discipline. Direction C: your own idea, unlike A and B.

Rules: one accent colour, used only for a wicket. Light theme. Numbers the same width. No gradients, glass, glow, stock photos, player faces, team logos or emoji. No card inside a card. It should not look like an existing score app. Use the real text above, not placeholder text.
```

## F2: the other states (after you pick a direction)

```
Take direction <A, B or C>. Keep colours, type and spacing exactly the same. Show the same screen in these states, side by side:
1. Wicket: a red band crosses the board for one second. Score stays readable.
2. Prediction locked, showing my choice 6-10
3. Prediction result: "9 runs, +10"
4. Offline: "Offline at 12.4"
5. Catching up: "You missed 14 balls: 23 runs, 1 wicket"
6. TV Sync on: "TV, 28 s behind"
7. First load, before any data
8. Chat tab with a refused message and its reason
Then show the live screen on a 1280-wide laptop, using the extra space for chat and scorecard beside the feed, not a stretched phone.
```

## Screens still to design after the live screen

Scorecard, Chat, Ask (with receipts sheet), Leaderboard, The Stands (page exists, plain), Sign in, TV, Radio bar. The plan's list of states for each is in the Design section of the plan.
