# Lock test: four ways to save a prediction while the over locks

Run on 2026-12-23, local Postgres 17 in Docker on a laptop, 5 repeats per method. Each run: writers fire predictions for 3 s, the worker's `UPDATE overs SET status = 'locked'` runs at 1.5 s.
A **late prediction** is a saved row whose `created_at` (`clock_timestamp()`) is later than a timestamp taken right after the lock committed.

| Method | Writers | Predictions saved | Late predictions | Lock statement wait (ms) |
|---|---|---|---|---|
| 1. check status, then insert | 40 | 1519 to 4182 | 0 to 1 | 15.8 to 35.1 |
| 2. lock the over row (FOR UPDATE) per prediction | 40 | 263 to 553 | 0 to 0 | 101.0 to 161.3 |
| 3. insert ... select ... status = 'open' FOR SHARE, one row | 40 | 2577 to 4701 | 0 to 0 | 23.5 to 633.8 |
| 4. same as 3, 100 predictions per statement | 2 | 14700 to 19800 | 0 to 0 | 5.6 to 53.1 |

## Why each behaves as it does
1. **Check, then insert.** Between the `SELECT` and the `INSERT` the lock can commit. The insert can still go through, so a late row appears in some runs but not all: it is a race, so the count varies from 0 upward between runs (in two full runs of this script, between 0 and 2 late rows per run, never more). Zero in a run does not mean it is safe. This is the version most code generators write.
2. **`FOR UPDATE` per prediction.** Writers take turns on the over row, so none can slip in after the lock. It is correct but serial: every writer queues behind the previous one.
3. **`FOR SHARE` per prediction.** Many writers hold the row together, so it is fast, and the lock `UPDATE` must wait for all of them to finish. A steady stream of writers can hold the lock statement back (up to about 1.5 s in an earlier run of this script, 0.6 s in the run recorded above), which would delay the ball, because the ball and the lock are one transaction.
4. **`FOR SHARE`, 100 per statement.** The same guarantee with far fewer lock acquisitions. The lock statement waits behind a few big statements, not hundreds of tiny ones. This is what the app uses (50 ms batches).

## What this test cannot prove
- It ran on one laptop with Postgres in Docker, not on the Azure VM, and with no network between the app and the database.
- Writers here call the database directly. Real requests also wait for the 50 ms batch window and the HTTP round trip.
- Postgres isolation is READ COMMITTED. A different isolation level would change the numbers.
- 5 repeats give a range, not a distribution. Repeat it on the real server.
