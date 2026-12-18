#!/usr/bin/env bash
# Mr UK / Skywood fixed-IP gateway: one-shot, idempotent setup for Ubuntu 24.04. Run as root.
#   sudo GATEWAY_DOMAIN=gw.mruk.co.tz GATEWAY_KEY="$(openssl rand -hex 32)" \
#        SELCOM_UPSTREAM=https://<selcom-host> [ADMIN_SSH_CIDR=203.0.113.7/32] ./setup.sh
# Re-run any time to update config or rotate the key. The key is never printed.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
log() { printf '==> %s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"
[ -r "$HERE/Caddyfile" ] || die "Caddyfile not found next to setup.sh"
# shellcheck source=/dev/null
. /etc/os-release
[ "${ID:-}" = ubuntu ] || die "Ubuntu is required (found ${ID:-unknown})"

# --- inputs -----------------------------------------------------------------------------
GATEWAY_DOMAIN="${GATEWAY_DOMAIN:-}"
GATEWAY_KEY="${GATEWAY_KEY:-}"
SELCOM_UPSTREAM="${SELCOM_UPSTREAM:-}"
ADMIN_SSH_CIDR="${ADMIN_SSH_CIDR:-}"

if [ -z "$GATEWAY_KEY" ] && [ -t 0 ]; then
  read -rsp "GATEWAY_KEY (min 32 chars, input hidden): " GATEWAY_KEY; echo
fi
[[ "$GATEWAY_DOMAIN" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || die "GATEWAY_DOMAIN must be a hostname such as gw.mruk.co.tz"
[ "${#GATEWAY_KEY}" -ge 32 ] || die "GATEWAY_KEY must be at least 32 characters (try: openssl rand -hex 32)"
[[ "$GATEWAY_KEY" =~ ^[A-Za-z0-9._~-]+$ ]] || die "GATEWAY_KEY may only contain A-Z a-z 0-9 . _ ~ - (try: openssl rand -hex 32)"
SELCOM_UPSTREAM="${SELCOM_UPSTREAM%/}"
[[ "$SELCOM_UPSTREAM" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || die "SELCOM_UPSTREAM must be an https origin without a path, e.g. https://example.com"
if [ -n "$ADMIN_SSH_CIDR" ]; then
  [[ "$ADMIN_SSH_CIDR" =~ ^[0-9.]+(/[0-9]{1,2})?$|^[0-9a-fA-F:]+/[0-9]{1,3}$ ]] || die "ADMIN_SSH_CIDR must be an IP or CIDR"
fi

export DEBIAN_FRONTEND=noninteractive

# --- packages ---------------------------------------------------------------------------
log "Installing packages"
apt-get update -qq
ON_ORACLE=0; grep -qi oraclecloud /sys/class/dmi/id/chassis_asset_tag 2>/dev/null && [ -f /etc/iptables/rules.v4 ] && ON_ORACLE=1
FW_PKG=ufw; [ "$ON_ORACLE" = 1 ] && FW_PKG=""
apt-get install -y -qq $FW_PKG fail2ban unattended-upgrades curl gpg apt-transport-https ca-certificates >/dev/null

# --- SSH hardening (refuse if it would lock us out) -------------------------------------
KEYS="$(cat /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys 2>/dev/null || true)"
if ! grep -qE '^(ssh-|ecdsa-|sk-)' <<<"$KEYS"; then
  die "no SSH authorized_keys found: add your public key first, otherwise disabling password login would lock you out"
fi
log "Hardening SSH"
# 00- so it wins over cloud-init's 50-cloud-init.conf (sshd uses the first value it sees).
cat > /etc/ssh/sshd_config.d/00-gateway-hardening.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
PermitEmptyPasswords no
MaxAuthTries 3
X11Forwarding no
CONF
sshd -t
systemctl reload ssh

# --- firewall ---------------------------------------------------------------------------
log "Configuring firewall"
RULES=/etc/iptables/rules.v4
if [ "$ON_ORACLE" = 1 ]; then
  # Oracle Cloud images ship their own iptables rules (needed for the boot volume); Oracle advises against ufw there.
  # Open 80/443 just before the image's final REJECT rule; SSH (22) is already allowed by the image.
  log "Oracle Cloud detected: opening 80/443 in $RULES (ufw not used)"
  for port in 443 80; do
    rule="-A INPUT -p tcp -m state --state NEW -m tcp --dport $port -j ACCEPT"
    grep -qF -- "$rule" "$RULES" || sed -i "0,/^-A INPUT -j REJECT/s//$rule\n-A INPUT -j REJECT/" "$RULES"
  done
  grep -qF -- "--dport 443 -j ACCEPT" "$RULES" || die "could not add the 443 rule to $RULES"
  iptables-restore < "$RULES"
  [ -z "$ADMIN_SSH_CIDR" ] || log "ADMIN_SSH_CIDR ignored on Oracle: limit SSH in the VCN security list instead"
else
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
if [ -n "$ADMIN_SSH_CIDR" ]; then
  ufw allow from "$ADMIN_SSH_CIDR" to any port 22 proto tcp >/dev/null
  # drop any earlier open-to-all SSH rule from a previous run
  ufw delete allow 22/tcp >/dev/null 2>&1 || true
else
  ufw allow 22/tcp >/dev/null
fi
ufw allow 80/tcp >/dev/null    # ACME HTTP challenge + redirect
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
fi

# --- fail2ban + automatic security updates ----------------------------------------------
log "Configuring fail2ban and unattended-upgrades"
cat > /etc/fail2ban/jail.d/gateway-sshd.local <<'CONF'
[sshd]
enabled = true
maxretry = 4
findtime = 10m
bantime = 1h
CONF
systemctl enable --now fail2ban >/dev/null 2>&1
systemctl restart fail2ban
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF

# --- Caddy (official apt repo) ----------------------------------------------------------
if ! command -v caddy >/dev/null; then
  log "Installing Caddy"
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt -o /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy >/dev/null
fi

log "Writing Caddy config"
install -d -m 755 /etc/caddy
install -m 644 -o root -g root "$HERE/Caddyfile" /etc/caddy/Caddyfile
# Secrets live only here: root-owned, mode 600, never printed. systemd (root) reads it, Caddy gets the values.
umask 077
ENVTMP="$(mktemp /etc/caddy/gateway.env.XXXXXX)"
{
  printf 'GATEWAY_SITE=%s\n' "$GATEWAY_DOMAIN"
  printf 'GATEWAY_KEY=%s\n' "$GATEWAY_KEY"
  printf 'SELCOM_UPSTREAM=%s\n' "$SELCOM_UPSTREAM"
} > "$ENVTMP"
chown root:root "$ENVTMP"; chmod 600 "$ENVTMP"
mv -f "$ENVTMP" /etc/caddy/gateway.env
umask 022

install -d /etc/systemd/system/caddy.service.d
cat > /etc/systemd/system/caddy.service.d/gateway.conf <<'CONF'
[Service]
EnvironmentFile=/etc/caddy/gateway.env
CONF
systemctl daemon-reload

# Validate with the same values before (re)starting.
# shellcheck source=/dev/null
( set -a; . /etc/caddy/gateway.env; set +a; caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 ) \
  || die "Caddyfile failed validation (run: caddy validate --config /etc/caddy/Caddyfile)"
systemctl enable caddy >/dev/null 2>&1
systemctl restart caddy

# --- smoke check (soft: DNS or certificate issuance may still be pending) ----------------
log "Checking /health (up to ~60 s while the certificate is issued)"
ok=0
for _ in $(seq 1 12); do
  if curl -fsS --max-time 5 "https://$GATEWAY_DOMAIN/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 5
done
IP="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)"
echo
if [ "$ok" -eq 1 ]; then log "Gateway is up: https://$GATEWAY_DOMAIN/health -> ok"; else
  echo "WARNING: https://$GATEWAY_DOMAIN/health did not answer yet. Check that the DNS A record points at this VM,"
  echo "         then: journalctl -u caddy -n 50 --no-pager"
fi
echo "Public IPv4 to give Selcom and Azania: ${IP:-<run: curl -4 https://api.ipify.org>}"
echo "Set the same GATEWAY_KEY as SELCOM_GATEWAY_KEY in Vercel (it is not shown here)."
