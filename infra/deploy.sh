#!/usr/bin/env bash
# Rolling deploy, run on the server: bash deploy.sh <image tag>
# New site files and migrations first, then one server at a time, then the workers.
# While one server restarts, Caddy sends fans to the other; a fan that was on the restarting server reconnects with its last ball.
# Roll back by deploying the previous tag: bash deploy.sh "$(cat .previous_tag)"
set -euo pipefail
cd "$(dirname "$0")"

TAG="${1:?usage: bash deploy.sh <image tag>}"
ENV_FILE="${ENV_FILE:-.env}"
STATE_DIR="${STATE_DIR:-.}"
HEALTHY_WAIT_S=90
WORKER_SETTLE_S=8

export IMAGE_TAG="$TAG"
compose() { docker compose ${PROJECT:+-p "$PROJECT"} --env-file "$ENV_FILE" -f docker-compose.prod.yml "$@"; }

wait_healthy() {
  local service="$1" id state
  for _ in $(seq 1 "$HEALTHY_WAIT_S"); do
    id="$(compose ps -q "$service")"
    state="$([ -n "$id" ] && docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null || echo none)"
    [ "$state" = healthy ] && { echo "  $service healthy"; return 0; }
    sleep 1
  done
  echo "ERROR: $service did not become healthy in ${HEALTHY_WAIT_S}s. Roll back with: bash deploy.sh \"\$(cat $STATE_DIR/.last_tag)\"" >&2
  compose logs --tail 30 "$service" >&2 || true
  return 1
}

echo "== deploying $TAG"
[ -n "${SKIP_PULL:-}" ] || compose pull
compose up -d postgres redis
compose run --rm migrate
compose run --rm webfiles
compose up -d --no-deps caddy
compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile

for server in server-1 server-2; do
  echo "== restarting $server"
  compose up -d --no-deps "$server"
  wait_healthy "$server"
done

for worker in worker-1 worker-2; do
  echo "== restarting $worker"
  compose up -d --no-deps "$worker"
  sleep "$WORKER_SETTLE_S"
done

[ -f "$STATE_DIR/.last_tag" ] && cp "$STATE_DIR/.last_tag" "$STATE_DIR/.previous_tag"
echo "$TAG" > "$STATE_DIR/.last_tag"
docker image prune -f >/dev/null
echo "== done: $TAG is live"
