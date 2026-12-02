#!/usr/bin/env bash
#
# Spore Floor - Proxmox VE LXC installer.
#
# Creates an unprivileged Debian container, installs Docker, and brings the app
# up with docker compose. Run this on the Proxmox HOST, as root.
#
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/mushroomhollow/spore-floor/main/deploy/proxmox-lxc.sh)"
#
# or from a checkout:
#
#   ./deploy/proxmox-lxc.sh --ctid 210 --port 8080
#
# Options:
#   --ctid N          container id              (default: next free)
#   --hostname NAME   container hostname        (default: spore-floor)
#   --port N          published host port       (default: 8080)
#   --cores N         vCPUs                     (default: 2)
#   --ram MB          memory                    (default: 1024)
#   --disk GB         disk size                 (default: 8)
#   --storage NAME    Proxmox storage for root  (default: local-lvm)
#   --bridge NAME     network bridge            (default: vmbr0)
#   --template NAME   LXC template              (default: debian-12-standard)
#   --repo URL        git repo to clone         (default: the public repo)
#   --local-dir PATH  push a local checkout instead of cloning
#   --destroy         remove the container first if it exists, then reinstall
#   --help            show this text
#
# Notes:
#   * The container is created unprivileged with nesting=1 and keyctl=1, which
#     is what Docker needs to run inside an LXC.
#   * Re-running against an existing container id stops unless --destroy is given.
#   * Nothing here touches the host beyond creating that one container.

set -euo pipefail

CTID=""
HOSTNAME_="spore-floor"
PORT="8080"
CORES="2"
RAM="1024"
DISK="8"
STORAGE="local-lvm"
BRIDGE="vmbr0"
TEMPLATE="debian-12-standard"
REPO_URL="https://github.com/mushroomhollow/spore-floor.git"
LOCAL_DIR=""
DESTROY="0"

die()  { echo "error: $*" >&2; exit 1; }
info() { echo "==> $*"; }

usage() { sed -n '3,32p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

while [ $# -gt 0 ]; do
  case "$1" in
    --ctid)       CTID="$2"; shift 2 ;;
    --hostname)   HOSTNAME_="$2"; shift 2 ;;
    --port)       PORT="$2"; shift 2 ;;
    --cores)      CORES="$2"; shift 2 ;;
    --ram)        RAM="$2"; shift 2 ;;
    --disk)       DISK="$2"; shift 2 ;;
    --storage)    STORAGE="$2"; shift 2 ;;
    --bridge)     BRIDGE="$2"; shift 2 ;;
    --template)   TEMPLATE="$2"; shift 2 ;;
    --repo)       REPO_URL="$2"; shift 2 ;;
    --local-dir)  LOCAL_DIR="$2"; shift 2 ;;
    --destroy)    DESTROY="1"; shift ;;
    --help|-h)    usage ;;
    *)            die "unknown option: $1 (try --help)" ;;
  esac
done

# ---------------------------------------------------------------- preflight

[ "$(id -u)" -eq 0 ] || die "run this as root on the Proxmox host"
command -v pct   >/dev/null || die "pct not found - is this a Proxmox VE host?"
command -v pveam >/dev/null || die "pveam not found - is this a Proxmox VE host?"

if [ -z "$CTID" ]; then
  CTID="$(pvesh get /cluster/nextid)"
fi
info "container id: $CTID"

if pct status "$CTID" >/dev/null 2>&1; then
  if [ "$DESTROY" = "1" ]; then
    info "destroying existing container $CTID"
    pct stop "$CTID" >/dev/null 2>&1 || true
    pct destroy "$CTID" --purge
  else
    die "container $CTID already exists - pass --destroy to replace it, or --ctid to pick another"
  fi
fi

if [ -n "$LOCAL_DIR" ]; then
  [ -f "$LOCAL_DIR/docker-compose.yml" ] || die "--local-dir has no docker-compose.yml: $LOCAL_DIR"
  info "will push local checkout: $LOCAL_DIR"
else
  command -v git >/dev/null || die "git not found on the host (or use --local-dir)"
fi

# ----------------------------------------------------------------- template

info "refreshing the template list"
pveam update >/dev/null

TEMPLATE_PATH="$(pveam available --section system \
  | awk -v t="$TEMPLATE" '$2 ~ t { print $2 }' | sort | tail -n1)"

if [ -z "$TEMPLATE_PATH" ]; then
  die "no template matching '$TEMPLATE' - check 'pveam available --section system'"
fi

if ! pveam list "$STORAGE" 2>/dev/null | grep -q "$TEMPLATE_PATH"; then
  info "downloading $TEMPLATE_PATH to $STORAGE"
  pveam download "$STORAGE" "$TEMPLATE_PATH"
else
  info "template already present: $TEMPLATE_PATH"
fi

# ---------------------------------------------------------------- create CT

info "creating container"
pct create "$CTID" "$STORAGE:vztmpl/$TEMPLATE_PATH" \
  --hostname "$HOSTNAME_" \
  --cores "$CORES" \
  --memory "$RAM" \
  --swap "$RAM" \
  --rootfs "$STORAGE:$DISK" \
  --net0 "name=eth0,bridge=$BRIDGE,ip=dhcp" \
  --unprivileged 1 \
  --features "nesting=1,keyctl=1" \
  --onboot 1 \
  --start 0 >/dev/null

info "starting container"
pct start "$CTID"

# ------------------------------------------------------------- wait for net

info "waiting for network"
for i in $(seq 1 60); do
  if pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1; then
    break
  fi
  [ "$i" -eq 60 ] && die "container has no working DNS after 60s"
  sleep 1
done

# ------------------------------------------------------------- provisioning

info "installing docker and git"
pct exec "$CTID" -- bash -euo pipefail -c '
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends ca-certificates curl gnupg git >/dev/null
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/debian/gpg \
    | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends \
    docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  systemctl enable --now docker >/dev/null 2>&1
'

# --------------------------------------------------------------- deploy app

APP_DIR="/opt/spore-floor"

if [ -n "$LOCAL_DIR" ]; then
  info "pushing local checkout into the container"
  pct exec "$CTID" -- mkdir -p "$APP_DIR"
  # tar over stdin avoids needing rsync on either side
  tar -C "$LOCAL_DIR" \
      --exclude=.git --exclude=node_modules \
      -cf - . | pct exec "$CTID" -- tar -C "$APP_DIR" -xf -
else
  info "cloning $REPO_URL"
  pct exec "$CTID" -- git clone --depth 1 "$REPO_URL" "$APP_DIR"
fi

info "building and starting the app"
pct exec "$CTID" -- bash -euo pipefail -c "
  cd '$APP_DIR'
  SPORE_FLOOR_PORT=$PORT docker compose up -d --build
"

# --------------------------------------------------------------------- done

IP="$(pct exec "$CTID" -- hostname -I 2>/dev/null | awk '{print $1}')"
echo
echo "--------------------------------------------------------------"
echo " Spore Floor is running"
echo
echo "   container : $CTID  ($HOSTNAME_)"
echo "   address   : http://${IP:-<container-ip>}:$PORT/"
echo "   app dir   : $APP_DIR"
echo
echo "   logs      : pct exec $CTID -- docker compose -f $APP_DIR/docker-compose.yml logs -f"
echo "   stop      : pct exec $CTID -- docker compose -f $APP_DIR/docker-compose.yml down"
echo "   update    : pct exec $CTID -- git -C $APP_DIR pull && \\"
echo "               pct exec $CTID -- docker compose -f $APP_DIR/docker-compose.yml up -d --build"
echo "--------------------------------------------------------------"
