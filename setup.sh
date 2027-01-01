#!/usr/bin/env bash
#
# VxPanel setup
#
# Sets up the VxPanel panel on a fresh Linux host:
#   - checks or installs Node.js 22
#   - installs the npm dependencies
#   - writes .env (port, random session secret)
#   - creates the owner account
#   - installs and starts the systemd service "vxpanel"
#
# Run on the server as root:
#   sudo bash setup.sh
#
# Options:
#   --port PORT          Port for the panel (default: 3001)
#   --email EMAIL        Owner e-mail address (default: owner@vxpanel.local)
#   --name NAME          Owner display name (default: Owner)
#   --password-stdin     Read the owner password from standard input
#   --force-unsupported  Continue on an unsupported system (test run, warns)
#   --no-service         Local install only: no root, no systemd, no start
#   -h, --help           Show this help
#
# License: VxPanel License 1.0 (see LICENSE)

set -Eeuo pipefail

SERVICE_NAME="vxpanel"
APP_USER="vxpanel"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
SETUP_SOURCE="${BASH_SOURCE[0]:-}"
if [ -n "$SETUP_SOURCE" ]; then
  INSTALL_DIR="$(cd "$(dirname "$SETUP_SOURCE")" 2>/dev/null && pwd || pwd)"
else
  # Running from a pipe: there is no script path.
  INSTALL_DIR="$(pwd)"
fi
ENV_FILE="${INSTALL_DIR}/.env"
DATA_DIR="${INSTALL_DIR}/data"
NODE_MAJOR_REQUIRED=22

PORT="3001"
OWNER_EMAIL=""
OWNER_NAME="Owner"
OWNER_PASSWORD=""
PASSWORD_STDIN=0
NO_SERVICE=0
FORCE_UNSUPPORTED=0
GENERATED_PASSWORD=""
HAS_TTY=0
NODE_BIN=""

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  BOLD=$'\033[1m'
  DIM=$'\033[2m'
  YELLOW=$'\033[33m'
  RED=$'\033[31m'
  RESET=$'\033[0m'
else
  BOLD=""
  DIM=""
  YELLOW=""
  RED=""
  RESET=""
fi

log() {
  printf '%s %s\n' "${BOLD}VxPanel${RESET}" "$*"
}

warn() {
  printf '%s %s\n' "${BOLD}VxPanel${YELLOW} warning${RESET}" "$*" >&2
}

die() {
  printf '%s %s\n' "${BOLD}VxPanel${RED} error${RESET}" "$*" >&2
  exit 1
}

on_error() {
  local code=$?
  local line="${1:-?}"
  printf '%s %s\n' "${BOLD}VxPanel${RED} error${RESET}" "Setup stopped at line ${line} (exit code ${code}). Read the message above, fix the cause and run setup.sh again." >&2
}

trap 'on_error "$LINENO"' ERR

usage() {
  cat <<EOF
VxPanel setup

Usage:
  setup.sh [options]

Options:
  --port PORT          Port for the panel (default: 3001)
  --email EMAIL        Owner e-mail address (default: owner@vxpanel.local)
  --name NAME          Owner display name (default: Owner)
  --password-stdin     Read the owner password from standard input (first line)
  --force-unsupported  Continue on an unsupported system (test run, warns)
  --no-service         Local install only: no root, no systemd, do not start
  -h, --help           Show this help

Supported systems (full install, root access):
  Ubuntu 22.04 LTS, Ubuntu 24.04 LTS
  Debian 11, Debian 12, Debian 13
  On any other system setup.sh asks on the terminal whether to try it
  anyway (default: No). This is a test run and not everything will work.
  Without a terminal (no TTY) it stops, unless --force-unsupported is set.

What it does:
  1. Checks the system and Node.js 22 (installs Node.js 22 when missing)
  2. Installs the npm dependencies (production only)
  3. Writes .env with a random SESSION_SECRET
  4. Asks for the owner e-mail and password and creates the owner account
     (the e-mail defaults to owner@vxpanel.local, an empty password
     generates a strong random one that is printed once)
  5. Installs the systemd service "vxpanel" and starts it
  6. Prints the URL of the panel

Exit codes: 0 = success, 1 = error (message on standard error)
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --port)
      [ "$#" -ge 2 ] || die "--port needs a value."
      PORT="$2"
      shift 2
      ;;
    --port=*)
      PORT="${1#*=}"
      shift
      ;;
    --email)
      [ "$#" -ge 2 ] || die "--email needs a value."
      OWNER_EMAIL="$2"
      shift 2
      ;;
    --email=*)
      OWNER_EMAIL="${1#*=}"
      shift
      ;;
    --name)
      [ "$#" -ge 2 ] || die "--name needs a value."
      OWNER_NAME="$2"
      shift 2
      ;;
    --name=*)
      OWNER_NAME="${1#*=}"
      shift
      ;;
    --password-stdin)
      PASSWORD_STDIN=1
      shift
      ;;
    --force-unsupported)
      FORCE_UNSUPPORTED=1
      shift
      ;;
    --no-service)
      NO_SERVICE=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "Unknown option: $1. Run with --help for usage."
      ;;
  esac
done

case "$PORT" in
  ''|*[!0-9]*) die "The port must be a number between 1 and 65535." ;;
esac
if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  die "The port must be a number between 1 and 65535."
fi

[ -f "$INSTALL_DIR/package.json" ] && [ -f "$INSTALL_DIR/server.js" ] || die "setup.sh must run from the VxPanel folder (package.json and server.js were not found in $INSTALL_DIR)."

# ---------- System checks ----------

[ "$(uname -s)" = "Linux" ] || die "VxPanel runs on Linux only. Nothing was installed."

if [ "$NO_SERVICE" -eq 0 ] && [ "$(id -u)" -ne 0 ]; then
  die "Run setup.sh as root, for example: sudo bash setup.sh (or use --no-service for a local setup without systemd)."
fi

OS_ID=""
OS_VERSION=""
if [ -r /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  OS_ID="${ID:-}"
  OS_VERSION="${VERSION_ID:-}"
fi

if [ -t 0 ] || [ -t 1 ]; then
  if { exec 3<>/dev/tty; } 2>/dev/null; then
    HAS_TTY=1
  fi
fi

ask_unsupported_confirm() {
  # Ask on the terminal. Default is No. Only an explicit yes continues.
  local answer=""
  printf '%s\n' "" >&3
  printf '%s\n' "VxPanel warning: This system is not supported yet (${OS_ID:-unknown} ${OS_VERSION:-unknown})." >&3
  printf '%s\n' "Supported: Ubuntu 22.04/24.04 LTS and Debian 11/12/13." >&3
  printf '%s\n' "This is a test run. Not everything will work." >&3
  printf '%s' "Try the installation anyway? [y/N]: " >&3
  IFS= read -r answer <&3 || answer=""
  answer="$(printf '%s' "$answer" | tr -d '[:space:]')"
  case "$answer" in
    y|Y|yes|YES|Yes|ja|JA|Ja) return 0 ;;
    *) return 1 ;;
  esac
}

if [ "$NO_SERVICE" -eq 0 ]; then
  case "${OS_ID}:${OS_VERSION}" in
    ubuntu:22.04|ubuntu:24.04|debian:11|debian:12|debian:13)
      log "Detected ${PRETTY_NAME:-$OS_ID $OS_VERSION}."
      ;;
    *)
      UNSUPPORTED_MSG="Unsupported system: ${OS_ID:-unknown} ${OS_VERSION:-unknown}. Supported: Ubuntu 22.04/24.04 LTS and Debian 11/12/13."
      if [ "$FORCE_UNSUPPORTED" -eq 1 ]; then
        warn "${UNSUPPORTED_MSG} Continuing because --force-unsupported is set. This is a test run: not everything will work."
      elif [ "$HAS_TTY" -eq 1 ]; then
        if ask_unsupported_confirm; then
          FORCE_UNSUPPORTED=1
          warn "${UNSUPPORTED_MSG} Continuing as a test run because you answered yes: not everything will work."
        else
          die "${UNSUPPORTED_MSG} Nothing was installed. Use --force-unsupported to try it anyway (test run)."
        fi
      else
        die "${UNSUPPORTED_MSG} Nothing was installed. No terminal for a question; use --force-unsupported to try it anyway (test run)."
      fi
      ;;
  esac
else
  APP_USER="$(id -un)"
  log "Local setup mode (--no-service): no root, no systemd, the panel is not started."
fi

if [ "$NO_SERVICE" -eq 0 ] && [ ! -d /run/systemd/system ]; then
  die "systemd was not found on this system. VxPanel needs systemd for the vxpanel service. Nothing was installed."
fi

# ---------- Interactive input helpers ----------

ask() {
  # ask "prompt" "default" -> prints the answer
  local prompt="$1" default="${2:-}" answer=""
  if [ "$HAS_TTY" -eq 1 ]; then
    printf '%s' "$prompt" >&3
    IFS= read -r -u 3 answer || answer=""
  fi
  [ -n "$answer" ] || answer="$default"
  printf '%s' "$answer"
}

ask_hidden() {
  # ask_hidden "prompt" -> prints the answer, no echo
  local prompt="$1" answer=""
  if [ "$HAS_TTY" -eq 1 ]; then
    printf '%s' "$prompt" >&3
    stty -echo <&3 2>/dev/null || true
    IFS= read -r -u 3 answer || answer=""
    stty echo <&3 2>/dev/null || true
    printf '\n' >&3
  fi
  printf '%s' "$answer"
}

is_valid_email() {
  [[ "$1" =~ ^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$ ]]
}

# ---------- Node.js 22 ----------

node_major_of() {
  "$1" -p "process.versions.node.split('.')[0]" 2>/dev/null || echo "0"
}

NODE_OK=0
if command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
  if [ "$(node_major_of "$NODE_BIN")" -ge "$NODE_MAJOR_REQUIRED" ]; then
    NODE_OK=1
    log "Node.js $("$NODE_BIN" -v) found."
  else
    log "Node.js $("$NODE_BIN" -v) is too old. Node.js ${NODE_MAJOR_REQUIRED} or newer is required."
  fi
fi

if [ "$NODE_OK" -eq 0 ]; then
  if [ "$NO_SERVICE" -eq 1 ]; then
    die "Node.js ${NODE_MAJOR_REQUIRED} or newer is required. Install it and run setup.sh again."
  fi
  export DEBIAN_FRONTEND=noninteractive
  log "Installing Node.js ${NODE_MAJOR_REQUIRED} ..."
  apt-get update -qq || die "apt-get update failed. Check the network connection and the package sources."
  apt-get install -y -qq --no-install-recommends ca-certificates curl gnupg || die "Could not install ca-certificates, curl and gnupg."
  NODE_SETUP="$(mktemp)"
  if ! curl -fsSL https://deb.nodesource.com/setup_${NODE_MAJOR_REQUIRED}.x -o "$NODE_SETUP"; then
    rm -f "$NODE_SETUP"
    die "Could not download the Node.js ${NODE_MAJOR_REQUIRED} setup script from nodejs.org. Check the network connection and try again."
  fi
  if ! bash "$NODE_SETUP"; then
    rm -f "$NODE_SETUP"
    die "The Node.js ${NODE_MAJOR_REQUIRED} setup script failed. Nothing else was changed."
  fi
  rm -f "$NODE_SETUP"
  apt-get install -y -qq --no-install-recommends nodejs || die "Could not install Node.js ${NODE_MAJOR_REQUIRED} with apt-get."
  command -v node >/dev/null 2>&1 || die "Node.js was installed but 'node' was not found in PATH."
  NODE_BIN="$(command -v node)"
  [ "$(node_major_of "$NODE_BIN")" -ge "$NODE_MAJOR_REQUIRED" ] || die "Node.js ${NODE_MAJOR_REQUIRED} is still not available after the install. Install it manually and run setup.sh again."
  log "Node.js $("$NODE_BIN" -v) installed."
fi

command -v npm >/dev/null 2>&1 || die "npm was not found. Install Node.js ${NODE_MAJOR_REQUIRED} with npm and run setup.sh again."

# ---------- Service user ----------

if [ "$NO_SERVICE" -eq 0 ]; then
  if ! id -u "$APP_USER" >/dev/null 2>&1; then
    log "Creating system user ${APP_USER} ..."
    if command -v useradd >/dev/null 2>&1; then
      useradd --system --home-dir "$INSTALL_DIR" --shell /usr/sbin/nologin "$APP_USER" || die "Could not create the system user ${APP_USER}."
    else
      adduser --system --home "$INSTALL_DIR" --shell /usr/sbin/nologin "$APP_USER" || die "Could not create the system user ${APP_USER}."
    fi
  fi
  RUNUSER_BIN="$(command -v runuser || true)"
  [ -n "$RUNUSER_BIN" ] || die "runuser was not found. It is part of util-linux and needed to run the panel as user ${APP_USER}."
fi

run_as_app() {
  if [ "$NO_SERVICE" -eq 1 ]; then
    "$@"
  else
    "$RUNUSER_BIN" -u "$APP_USER" -- "$@"
  fi
}

fix_owner() {
  if [ "$NO_SERVICE" -eq 0 ]; then
    chown "$APP_USER:$APP_USER" "$1" 2>/dev/null || true
  fi
}

# ---------- Dependencies ----------

log "Installing npm dependencies (production only) ..."
if [ -f "$INSTALL_DIR/package-lock.json" ]; then
  ( cd "$INSTALL_DIR" && npm ci --omit=dev --no-audit --no-fund ) || die "npm ci failed. Check the network connection and the Node.js installation."
else
  ( cd "$INSTALL_DIR" && npm install --omit=dev --no-audit --no-fund ) || die "npm install failed. Check the network connection and the Node.js installation."
fi

# ---------- Environment file ----------

gen_secret() {
  "$NODE_BIN" -e "process.stdout.write(require('crypto').randomBytes(48).toString('hex'))"
}

if [ -f "$ENV_FILE" ]; then
  log ".env already exists. Keeping the current values."
  EXISTING_PORT="$(grep -E '^PORT=' "$ENV_FILE" | tail -n 1 | cut -d= -f2 | tr -d '[:space:]' || true)"
  if [ -n "$EXISTING_PORT" ]; then
    PORT="$EXISTING_PORT"
  fi
else
  log "Writing .env (port ${PORT}, random session secret) ..."
  SECRET="$(gen_secret)"
  [ "${#SECRET}" -ge 64 ] || die "Could not generate a session secret with Node.js."
  (
    umask 077
    cat > "$ENV_FILE" <<EOF
# VxPanel environment – written by setup.sh on $(date -u +%Y-%m-%d)
HOST=0.0.0.0
PORT=${PORT}
NODE_ENV=production
SESSION_SECRET=${SECRET}
SESSION_TTL_HOURS=168
COOKIE_SECURE=auto
TRUST_PROXY=0
DATA_DIR=./data
EOF
  ) || die "Could not write ${ENV_FILE}."
  unset SECRET
  fix_owner "$ENV_FILE"
  chmod 640 "$ENV_FILE" 2>/dev/null || true
fi

mkdir -p "$DATA_DIR" || die "Could not create the data folder ${DATA_DIR}."
chmod 700 "$DATA_DIR" 2>/dev/null || true
fix_owner "$DATA_DIR"

# ---------- Owner account ----------

owner_exists() {
  (
    cd "$INSTALL_DIR"
    run_as_app "$NODE_BIN" -e "
      const path = require('node:path');
      const { Store } = require('./src/store.js');
      try {
        const store = new Store(path.join(process.cwd(), 'data')).load();
        const owner = store.ownerRole();
        const has = Boolean(owner && store.users().some((u) => u.roleId === owner.id && u.status === 'active'));
        process.exit(has ? 0 : 1);
      } catch (e) { process.exit(1); }
    "
  ) >/dev/null 2>&1
}

validate_password() {
  printf '%s' "$1" | "$NODE_BIN" -e "
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.on('end', () => {
      const { validatePassword } = require(process.argv[1]);
      const err = validatePassword(data);
      if (err) { console.log(err); process.exit(2); }
    });
  " "$INSTALL_DIR/src/security.js" 2>/dev/null
}

run_owner_script() {
  (
    cd "$INSTALL_DIR"
    printf '%s\n' "$OWNER_PASSWORD" | run_as_app "$NODE_BIN" "$INSTALL_DIR/scripts/create-owner.js" --email "$OWNER_EMAIL" --name "$OWNER_NAME" --password-stdin
  )
}

if [ "$PASSWORD_STDIN" -eq 0 ] && owner_exists; then
  log "An active owner account already exists. Skipping the owner prompt."
else
  if [ -z "$OWNER_EMAIL" ]; then
    if [ "$HAS_TTY" -eq 1 ]; then
      OWNER_EMAIL=""
      for _ in 1 2 3; do
        OWNER_EMAIL="$(ask "Owner e-mail [owner@vxpanel.local]: " "owner@vxpanel.local")"
        if is_valid_email "$OWNER_EMAIL"; then
          break
        fi
        printf '  That is not a valid e-mail address. Try again.\n' >&3
        OWNER_EMAIL=""
      done
    else
      OWNER_EMAIL="owner@vxpanel.local"
    fi
  fi
  is_valid_email "$OWNER_EMAIL" || die "Invalid owner e-mail address: ${OWNER_EMAIL}"
  OWNER_NAME="${OWNER_NAME:-Owner}"

  if [ "$PASSWORD_STDIN" -eq 1 ]; then
    IFS= read -r OWNER_PASSWORD || OWNER_PASSWORD=""
  else
    if [ "$HAS_TTY" -eq 1 ]; then
      printf '%s' "Owner password for ${OWNER_EMAIL} (min 10 characters, leave empty to generate one): " >&3
      OWNER_PASSWORD="$(ask_hidden "")"
      if [ -n "$OWNER_PASSWORD" ]; then
        OWNER_REPEAT="$(ask_hidden "Repeat owner password: ")"
        [ "$OWNER_PASSWORD" = "$OWNER_REPEAT" ] || die "The passwords do not match. Nothing was changed."
        unset OWNER_REPEAT
      fi
    else
      warn "No terminal for the password prompt. Generating a random owner password."
    fi
    if [ -z "$OWNER_PASSWORD" ]; then
      OWNER_PASSWORD="$("$NODE_BIN" -e "process.stdout.write(require('crypto').randomBytes(15).toString('base64url'))")"
      [ "${#OWNER_PASSWORD}" -ge 10 ] || die "Could not generate an owner password."
      GENERATED_PASSWORD="$OWNER_PASSWORD"
    fi
  fi

  if ! PASSWORD_ERROR="$(validate_password "$OWNER_PASSWORD")"; then
    die "The owner password is not valid: ${PASSWORD_ERROR:-use at least 10 characters.} Nothing was changed."
  fi

  log "Creating owner account for ${OWNER_EMAIL} ..."
  if ! run_owner_script; then
    die "Could not create the owner account. Read the error above and run setup.sh again."
  fi
  unset OWNER_PASSWORD
fi

# ---------- systemd service ----------

if [ "$NO_SERVICE" -eq 0 ]; then
  log "Installing the systemd service ${SERVICE_NAME} ..."
  cat > "$SERVICE_FILE" <<EOF || die "Could not write ${SERVICE_FILE}."
[Unit]
Description=VxPanel - self-hosted game server panel
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${NODE_BIN} ${INSTALL_DIR}/server.js
Restart=on-failure
RestartSec=3
TimeoutStopSec=15
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
ProtectKernelTunables=true
ProtectControlGroups=true
ReadWritePaths=${DATA_DIR}

[Install]
WantedBy=multi-user.target
EOF
  chmod 644 "$SERVICE_FILE"

  systemctl daemon-reload || die "systemctl daemon-reload failed."
  systemctl enable "$SERVICE_NAME" >/dev/null 2>&1 || warn "Could not enable ${SERVICE_NAME} at boot. Run: systemctl enable ${SERVICE_NAME}"
  systemctl restart "$SERVICE_NAME" || die "Could not start the ${SERVICE_NAME} service. Run 'journalctl -u ${SERVICE_NAME} -n 50' for details."
else
  log "Local setup complete. Start the panel with: npm start"
fi

# ---------- Health check ----------

http_ok() {
  "$NODE_BIN" -e "
    const http = require('node:http');
    const req = http.get({ host: '127.0.0.1', port: Number(process.argv[1]), path: '/login', timeout: 2500 }, (res) => {
      res.resume();
      process.exit(res.statusCode === 200 ? 0 : 1);
    });
    req.on('timeout', () => { req.destroy(); process.exit(1); });
    req.on('error', () => process.exit(1));
  " "$PORT" >/dev/null 2>&1
}

if [ "$NO_SERVICE" -eq 0 ]; then
  STARTED=0
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    sleep 1
    if systemctl is-active --quiet "$SERVICE_NAME" && http_ok; then
      STARTED=1
      break
    fi
  done
  if [ "$STARTED" -ne 1 ]; then
    systemctl status "$SERVICE_NAME" --no-pager -l >&2 || true
    journalctl -u "$SERVICE_NAME" -n 30 --no-pager >&2 || true
    die "The ${SERVICE_NAME} service did not answer on port ${PORT}. See the service status and log above."
  fi
  log "The ${SERVICE_NAME} service is running."
fi

# ---------- Summary ----------

SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
[ -n "$SERVER_IP" ] || SERVER_IP="<server-ip>"

printf '\n'
printf '%s\n' "${BOLD}------------------------------------------------------------${RESET}"
printf '%s\n' "${BOLD} VxPanel setup finished${RESET}"
printf '\n'
printf ' Panel URL:       %shttp://%s:%s/%s\n' "${BOLD}" "$SERVER_IP" "$PORT" "${RESET}"
printf ' Local URL:       http://localhost:%s/\n' "$PORT"
if [ -n "$OWNER_EMAIL" ]; then
  printf ' Owner e-mail:    %s\n' "$OWNER_EMAIL"
fi
if [ -n "$GENERATED_PASSWORD" ]; then
  printf ' Owner password:  %s%s%s  (generated, shown only this once)\n' "${BOLD}" "$GENERATED_PASSWORD" "${RESET}"
fi
printf ' Install folder:  %s\n' "$INSTALL_DIR"
printf ' Data file:       %s/db.json\n' "$DATA_DIR"
if [ "$NO_SERVICE" -eq 0 ]; then
  printf ' Service:         systemctl status %s  |  journalctl -u %s -f\n' "$SERVICE_NAME" "$SERVICE_NAME"
fi
printf '\n'
printf ' Next steps:\n'
printf '   1. Open the URL and sign in with the owner account.\n'
printf '   2. Open port %s in your firewall if you cannot reach the panel.\n' "$PORT"
printf '   3. Put the panel behind a reverse proxy with HTTPS so the session\n'
printf '      cookie gets the Secure flag (COOKIE_SECURE=auto does this).\n'
printf '%s\n' "${BOLD}------------------------------------------------------------${RESET}"
