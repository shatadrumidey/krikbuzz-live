# Design

Source: the owner's Figma Make export (26 Dec). The look is final. This file wins over the design skills and over the plan's design rules. The exact values live in [apps/web/src/index.css](../apps/web/src/index.css).

## Colours
| Token | Hex | Use |
|---|---|---|
| ground | #f4f1ec | page |
| ivory | #fcfbf8 | cards, ball seam |
| ink | #5a665b | body text |
| char | #2c3a2e | strong text on sage and olive |
| ondark | #e4e1d7 | text on the score card |
| moss / accent | #455447 | links, score card, fours and sixes in the feed |
| red | #682331 | primary button, wicket, the match ball, boundaries in "This over" |
| tint | #e6e8dc | focused field, message being sent |

Score card: gradient 150deg #455447, #3b493d 55%, #2c3a2e. Prediction card: 34% #939c78 over ivory. Leaderboard button: #b6bca3.

## Type
- Caros Soft 400 and 700 for text. KPRO Display for the score and other large numbers. Both are in `apps/web/public/fonts`.
- Score 84 px (112 px on large screens, 70 px under 366 px). Headline 44 px (56 px large). Heading 18 px bold. Body 16 px. Tag 13 px capitals, 0.1em spacing.

## Shapes and space
- Cards: radius 30 px, padding 24 px, one soft shadow, no outlines.
- Buttons and fields: radius 18 px, 52 px high (44 px small). Rows 56 px.
- Page: max 1200 px, 20 px sides (32 px from 768 px). Gaps 20 px (32 px large).
- Phone: a floating dock with Feed, Score, Chat, Ask. From 768 px the panels sit side by side and the dock goes.

## Motion
- A ball is animated on the small ground: delivery 420 ms, then the shot. Four: the rope flashes and the umpire waves. Six: a ring and both arms up. Wicket: stumps and bails fly, finger up. FOUR, SIX or WICKET rises over the ground.
- The score digits roll, the "This over" ball rolls in and the feed row opens only after the ball has landed.
- Ball-shaped details: the switch knob, the send button throwing a ball, menu bails falling, the loading ball bouncing.
- "Reduce motion" (setting or system) stops movement. Impact words still appear.

## Words
Short and plain. Buttons say the action: "Sync to TV", "Go live", "Sign in to chat". Errors say what to do next.

## Changed from the export, because the data is real
- Shots are aimed by the ball's `zone`, so the picture agrees with the commentary. Motion and timing are unchanged.
- "This over" grows past six places when there are wides or no-balls.
- "Play match" and the demo sign-in are gone: the match is always live.
- The Stands shows the recorded seat run above the export's chat.
