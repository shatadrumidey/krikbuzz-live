#!/usr/bin/env bash
# Fresh Ubuntu 24.04 machine, run once as root: sudo bash setup.sh <domain>
# Installs Docker, adds 2 GB of swap, opens only ports 22, 80 and 443, raises the open-file and
# connection limits, bans repeated failed logins, and creates /opt/krikbuzz with a .env that holds random secrets.
# Running it again is safe: every step checks first.
set -euo pipefail

DOMAIN="${1:?usage: sudo bash setup.sh <domain>}"
APP_DIR=/opt/krikbuzz
APP_USER="${SUDO_USER:-azureuser}"
SWAP_GB=2
NOFILE=65535
SOMAXCONN=4096
BACKUP_HOUR=2
GHCR_OWNER="${GHCR_OWNER:-shatadrumidey}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@krikbuzz.example}"

[ "$(id -u)" = 0 ] || { echo "Run with sudo." >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== packages"
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg ufw fail2ban cron openssl >/dev/null

echo "== docker"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
fi
cat > /etc/docker/daemon.json <<EOF
{
  "default-ulimits": { "nofile": { "Name": "nofile", "Hard": $NOFILE, "Soft": $NOFILE } },
  "log-driver": "local",
  "log-opts": { "max-size": "20m", "max-file": "3" }
}
EOF
systemctl enable --now docker
systemctl restart docker
usermod -aG docker "$APP_USER"

echo "== swap ${SWAP_GB} GB"
if ! swapon --show | grep -q /swapfile; then
  [ -f /swapfile ] || { fallocate -l "${SWAP_GB}G" /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; }
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== limits"
cat > /etc/sysctl.d/99-krikbuzz.conf <<EOF
net.core.somaxconn = $SOMAXCONN
net.ipv4.tcp_max_syn_backlog = $SOMAXCONN
fs.file-max = 200000
vm.swappiness = 10
EOF
sysctl --system >/dev/null
cat > /etc/security/limits.d/99-krikbuzz.conf <<EOF
* soft nofile $NOFILE
* hard nofile $NOFILE
EOF

echo "== firewall and login protection"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
for p in 22 80 443; do ufw allow "$p/tcp" >/dev/null; done
ufw --force enable >/dev/null
systemctl enable --now fail2ban

echo "== $APP_DIR"
install -d -o "$APP_USER" -g "$APP_USER" "$APP_DIR" "$APP_DIR/backups"
if [ ! -f "$APP_DIR/.env" ]; then
  ( umask 077
  cat > "$APP_DIR/.env" <<EOF
COMPOSE_FILE=docker-compose.prod.yml
DOMAIN=$DOMAIN
GHCR_OWNER=$GHCR_OWNER
IMAGE_TAG=latest
POSTGRES_PASSWORD=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -hex 32)
ADMIN_EMAIL=$ADMIN_EMAIL
ADMIN_PASSWORD=$(openssl rand -hex 12)
GROQ_API_KEY=
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
EOF
  )
  chown "$APP_USER:$APP_USER" "$APP_DIR/.env"
  echo "   created .env with random secrets (mode 600)"
else
  echo "   .env already exists, left alone"
fi

echo "== nightly database dump, kept 3 days"
cat > "$APP_DIR/backup.sh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
cd /opt/krikbuzz
KEEP_DAYS=3
docker compose --env-file .env -f docker-compose.prod.yml exec -T postgres pg_dump -U krikbuzz -Fc krikbuzz > "backups/db-$(date +%F).dump"
find backups -name 'db-*.dump' -mtime +$((KEEP_DAYS - 1)) -delete
EOF
chmod +x "$APP_DIR/backup.sh"
chown "$APP_USER:$APP_USER" "$APP_DIR/backup.sh"
echo "0 $BACKUP_HOUR * * * $APP_USER /opt/krikbuzz/backup.sh >> /opt/krikbuzz/backups/backup.log 2>&1" > /etc/cron.d/krikbuzz-backup

echo "== done. Log out and back in once so the docker group applies to $APP_USER."
