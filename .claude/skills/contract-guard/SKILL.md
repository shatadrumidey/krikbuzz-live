---
name: contract-guard
description: Use after changing an API route, a WebSocket message, a table or a rule in docs/SPEC.md, and before every deploy.
---
1. Read the section of docs/SPEC.md that covers the change.
2. Run `pnpm contract` against the local app. For a deploy, run it again with TARGET_URL set to the live link.
3. For each failure report: the rule broken, what the app returned, what the spec requires, and the file most likely at fault.
4. Fix the app, never the test. If the test itself contradicts the spec, stop and ask.
5. Finish with a table: rule, pass or fail, evidence.
