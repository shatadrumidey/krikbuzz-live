# Krikbuzz Live
Real-time cricket match centre. The rules are in docs/SPEC.md. If code and spec disagree, stop and decide which is right.
Brief constraints that tests use: see docs/SPEC.md section 2-4. Deadline: 27 Dec 2026, before midnight.

## Commands
- pnpm dev        start everything locally
- pnpm check      types, lint and unit tests (must stay under 30 s)
- pnpm contract   contract tests, TARGET_URL picks laptop or live
- pnpm crowd      simulated fans

## How to work
- Windows native, PowerShell or Git Bash. No WSL, no bash-only scripts in the repo.
- Plan first for anything touching more than two files.
- Write the failing test before the code for: engine, replay, lock, slots.
- One job per change. No extra features, no speculative options.
- Show evidence: paste test output or a screenshot. Never say "should work".
- Log each choice as one line in docs/DECISIONS.md: picked, rejected, why.

## Code style
- TypeScript strict. No `any`. Validate every outside input with Zod.
- Settings live as named constants at the top of the file. Secrets come from environment variables only.
- Few comments. Comment only a rule that would surprise a reader.
- packages/engine has no imports from Node, no Date, no Math.random.
- Do not add a dependency without saying its size and why.

## Never
- Never await an AI call while saving or sending a ball.
- Never trust a role, points or time sent by the client.
- Never reset seq.
- Never edit a contract test to make it pass.
- If two design skills disagree, docs/DESIGN.md wins.
