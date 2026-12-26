# Deploy log: 25 Dec 2026

The live site is `https://krikbuzz-live.indiasouthcentral.cloudapp.azure.com`. How the machine is built and how a deploy works is in `infra/README.md`. This file records what was done and measured.

## The machine

| | |
|---|---|
| Cloud | Azure for Students, resource group `krikbuzz-rg` |
| Region | `indiasouthcentral` (Hyderabad). Central India is blocked for this subscription; a policy allows only `indonesiacentral`, `indiasouthcentral`, `austriaeast`, `eastasia`, `japaneast`. |
| Size | `Standard_B2als_v2`: 2 CPUs, 3.9 GB memory. 30 GB standard SSD, 29 GB usable. |
| System | Ubuntu 24.04.5 LTS, Docker 29.10.2, Compose 5.8.1 |
| Network | fixed IP and free Azure name; ports 22, 80, 443 open; SSH by key only, fail2ban on |
| Quota | 6 vCPUs per region, so the second (crowd) machine for P23 fits |
| Prepared with | `infra/setup.sh`: 2 GB swap, `somaxconn` 4096, open files 65,535, nightly dump kept 3 days |

## Steps and what went wrong

1. `az login --use-device-code` (the pop-up sign-in had no box to type an email). Registered the Compute, Network and Storage providers, which a new subscription lacks.
2. Created the machine, then ran `setup.sh`. First SSH login failed because my key had been locked with a passphrase of two quote marks; the passphrase was removed from the local key file (the server only holds the public half).
3. Built and ran the whole Compose stack on the laptop first (project name `kbtest`, so the development database was untouched). Found and fixed there: the migration job lacked the production secrets (the new start-up guard refused to run, as designed); the crowd tool's controller connection did not reconnect after a restart (fixed with a test).
4. GitHub: private repository `shatadrumidey/krikbuzz-live`. First CI run failed (`ERR_PNPM_IGNORED_BUILDS`, fixed by allowing esbuild's build step). First deploy run failed (the deploy job's token could not read packages, fixed with `packages: read`). The second run deployed: checks 36 s, three images in 35 s each, deploy 1 min 26 s.
5. Loaded the data that is not in git: the dump of `planned_matches`, `planned_balls` and `radio_clips` (8,391 rows; 30, 7,144 and 1,217 after loading, the same as the laptop) and `audio/radio` (1,210 files, 70.3 MB) into the audio volume.
6. Put the Groq key in the server's `.env` (rules-only is the default; the key lets Ask use the AI router, limited to 90 calls a day in the code).

## Measured

- **Contract tests on the live link:** 9 files, 27 tests, all pass.
- **50 simulated fans on the live link, 2 minutes, from the laptop over the internet** (match `lab`): 2,550 balls received, 0 missing, 0 repeated, 0 out of order, 0 reconnects. Delay of live balls: median 57 ms, 99th percentile 758 ms, worst 1,212 ms. The delays include the home internet connection to Hyderabad, not only the server.
- **The same run again on 26 Dec**, after the web UI and AI commentary deploys (`--mode uniform --ramp-per-second 25 --start`): 2,465 live balls, 0 missing, 0 repeated, 0 out of order, 0 reconnects. Delay median 94 ms, 99th percentile 252 ms, worst 686 ms. Catch-up after connecting: median 588 ms, worst 838 ms.
- **Rolling deploy with 300 fans on a laptop copy of the stack** (not the live machine): 44,100 balls received, 0 missing, 0 repeated, 0 out of order; 340 reconnects; live-ball delay median 56 ms, 99th percentile 2.45 s, worst 2.9 s (balls received while a fan was reconnecting); longest catch-up 4.1 s. Memory at rest on the laptop copy: about 85 MB per server, 65 MB per worker, 62 MB Postgres, 18 MB Caddy.
- **A radio clip from the live site:** valid Ogg Opus, range requests answered with 206.

## Not measured yet

- A deploy on the live machine under load. The drill above ran on a laptop.
- Memory use of the live machine under 10,000 fans (P23).
- The 2 GB swap and 3.2 GB of limits on a 3.9 GB machine have not been tested under pressure.
