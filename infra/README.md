# Running Krikbuzz Live on one Ubuntu machine

Everything runs from one Docker Compose file on a machine with 2 CPUs and 4 GB. Only Caddy opens ports (80 and 443); the database and Redis cannot be reached from outside. You never build on the server: GitHub builds the images and the server downloads them.

| File | What it does |
|---|---|
| `Dockerfile` | Builds three images: `server`, `worker` and `web` (the built site, copied into a volume that Caddy serves). |
| `docker-compose.prod.yml` | caddy, server-1, server-2, worker-1, worker-2, postgres, redis. Memory limits add up to 3.2 GB. |
| `Caddyfile` | HTTPS by itself, the site's files, and `/api`, `/audio` and `/ws` sent to the least busy healthy server. |
| `setup.sh` | Prepares a fresh Ubuntu machine: Docker, 2 GB swap, firewall, limits, login protection, a `.env` with random secrets, a nightly database dump. |
| `deploy.sh` | Runs on the server: pulls the images, migrates the database, then restarts one server at a time. |
| `../.github/workflows/deploy.yml` | On every push to `main`: check, build the three images, push them to ghcr.io, run `deploy.sh` over SSH. |

## Once, on a new machine

1. **Create the machine** (Azure CLI, already signed in). Ubuntu 24.04, 2 CPUs and 4 GB, a fixed IP with a free name, SSH keys only:
   ```
   az group create --name krikbuzz-rg --location indiasouthcentral
   az network public-ip create --resource-group krikbuzz-rg --name krikbuzz-ip --sku Standard --allocation-method Static --dns-name krikbuzz-live
   az network nsg create --resource-group krikbuzz-rg --name krikbuzz-nsg
   az network nsg rule create --resource-group krikbuzz-rg --nsg-name krikbuzz-nsg --name allow-ssh   --priority 100 --access Allow --direction Inbound --protocol Tcp --destination-port-ranges 22  --source-address-prefixes "*"
   az network nsg rule create --resource-group krikbuzz-rg --nsg-name krikbuzz-nsg --name allow-http  --priority 110 --access Allow --direction Inbound --protocol Tcp --destination-port-ranges 80  --source-address-prefixes "*"
   az network nsg rule create --resource-group krikbuzz-rg --nsg-name krikbuzz-nsg --name allow-https --priority 120 --access Allow --direction Inbound --protocol Tcp --destination-port-ranges 443 --source-address-prefixes "*"
   az vm create --resource-group krikbuzz-rg --name krikbuzz-vm --image Ubuntu2404 --size Standard_B2als_v2 --admin-username azureuser --authentication-type ssh --ssh-key-values ~/.ssh/krikbuzz_azure.pub --public-ip-address krikbuzz-ip --nsg krikbuzz-nsg --nsg-rule NONE --os-disk-size-gb 30 --storage-sku StandardSSD_LRS
   ```
   The student subscription only allows five regions (`indonesiacentral`, `indiasouthcentral`, `austriaeast`, `eastasia`, `japaneast`); the first time, `az provider register` for `Microsoft.Compute`, `Microsoft.Network` and `Microsoft.Storage` is needed.
2. **Prepare it:** copy `setup.sh` over and run it once.
   ```
   scp -i ~/.ssh/krikbuzz_azure infra/setup.sh azureuser@krikbuzz-live.indiasouthcentral.cloudapp.azure.com:/tmp/
   ssh -i ~/.ssh/krikbuzz_azure azureuser@krikbuzz-live.indiasouthcentral.cloudapp.azure.com "sudo bash /tmp/setup.sh krikbuzz-live.indiasouthcentral.cloudapp.azure.com"
   ```
   It writes `/opt/krikbuzz/.env`. Passwords there are random and stay on the server. `GROQ_API_KEY` is empty until you put one in.
3. **Add the GitHub secrets** (repository, Settings, Secrets and variables, Actions): `VM_HOST` (the machine's address), `VM_USER` (`azureuser`), `VM_SSH_KEY` (the private half of a key made only for deploys, whose public half is in the server's `~/.ssh/authorized_keys`), `VM_KNOWN_HOSTS` (the output of `ssh-keyscan -t ed25519 <address>`, so a fake server cannot take the deploy). Nothing else is needed: the server downloads the images with a temporary token that GitHub gives each run.
4. **Load the data that is not in git:** the 30 planned matches and their radio rows, and the audio files (`audio/radio`, about 71 MB). The files are not in the repository because they are made by the factory. See "Loading data" below.
5. **Push to `main`.** The workflow runs everything else.

## Every deploy

Automatic on a push to `main`. In order: checks, three images, then on the server `deploy.sh`:

1. pull the new images, run the database migration, copy the new site files into the shared volume, and reload Caddy's config (a reload keeps connections open);
2. restart **server-1**, wait until it reports healthy; then **server-2** the same way;
3. restart the workers one at a time (one is the leader, the other waits).

### What a connected fan sees

The restarting server closes its sockets with code 1012 "restarting". Caddy stops sending it new connections as soon as its health check fails, and retries a refused connection on the other server for up to 5 seconds. The phone reconnects with its last ball number and its seat key; the key is valid on either server, so it lands on the other one and the server replays the balls it missed. A fan who missed two or more balls sees the "You missed N balls" strip. Nothing is lost.

Measured on a laptop with the same Compose file and 300 simulated fans during a full rolling deploy: 0 balls missing, repeated or out of order out of 44,100 received; 340 reconnects; live-ball delay median 56 ms, 99th percentile 2.45 s, worst 2.9 s (balls received while the fan was reconnecting); longest catch-up 4.1 s. Not tested: a deploy during a 10,000-fan load.

## Roll back

Every deploy remembers the one before it. On the server:
```
cd /opt/krikbuzz
bash deploy.sh "$(cat .previous_tag)"
```
Any older tag works too: they are the commit ids shown under the repository's Packages (`sha-<commit>`). A migration is not undone by this, so keep migrations additive.

## Backups

`/opt/krikbuzz/backups/db-<date>.dump` every night at 02:00 server time, the last 3 kept. Restore into a running database:
```
cd /opt/krikbuzz
docker compose exec -T postgres pg_restore -U krikbuzz -d krikbuzz --clean --if-exists < backups/db-YYYY-MM-DD.dump
```
The audio files and `.env` are not in the dump.

## Loading data

From the laptop, with the development database running:
```
docker exec krikbuzz-postgres-1 pg_dump -U krikbuzz -d krikbuzz --data-only --column-inserts -t planned_matches -t planned_balls -t radio_clips > planned.sql
tar -cf - audio/radio | ssh -i ~/.ssh/krikbuzz_azure azureuser@<address> "docker run --rm -i -v krikbuzz-prod_audio:/audio busybox tar -xf - -C /audio --strip-components=1 && echo audio copied"
scp planned.sql azureuser@<address>:/tmp/ && ssh azureuser@<address> "cd /opt/krikbuzz && docker compose exec -T postgres psql -U krikbuzz -d krikbuzz < /tmp/planned.sql"
```
(What was done on the live machine, and what was measured, is in `docs/DEPLOY-LOG.md`.)

## Everyday commands (on the server, in `/opt/krikbuzz`)

```
docker compose ps                     # what is running and healthy
docker compose logs -f server-1       # one service's log
docker stats --no-stream              # memory per container
docker compose restart server-2       # restart one thing
```

## Known limits

- One machine: if it goes down the site goes down. Two servers and two workers protect against a restart, not against losing the machine.
- Redis keeps nothing on disk. After a Redis restart the live messages continue, and rate-limit counters start from zero.
- The images are about 400 MB each because they carry the TypeScript runtime and every production dependency; the VM has 27 GB free.
