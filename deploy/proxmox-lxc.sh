#!/usr/bin/env bash
#
# Spore Floor - installer / provisioner.
#
# Three ways to run it:
#
#   1. On a Proxmox VE host, as root - creates a container, then provisions it:
#        ./deploy/proxmox-lxc.sh --ip 10.0.0.50/24 --gw 10.0.0.1 --nameserver 10.0.0.1
#
#   2. Against a container that already exists - created through the Proxmox API,
#      the GUI, or by hand - provisions it in place:
#        ./deploy/proxmox-lxc.sh --existing 201
#
#   3. On a plain Debian/Ubuntu container or VM you already have - installs
#      Docker and the app on the machine it runs on:
#        ./deploy/proxmox-lxc.sh --local
#
# By default it runs the image CI published. Pass --build to build from source
# instead, or --local-dir to push a working tree and build that.

set -euo pipefail

# ------------------------------------------------------------------ defaults

CTID=""
EXISTING=""
LOCAL_MODE="0"
UPDATE_ONLY="0"

HOSTNAME_="spore-floor"
PORT="8080"
CORES="2"
RAM="1024"
DISK="8"
STORAGE="local-lvm"
BRIDGE="vmbr0"
TEMPLATE="debian-13-standard"

IP=""
GW=""
NS=""
KEYCTL="0"

REPO_URL="https://github.com/mushroomhollow/spore-floor.git"
REPO_BRANCH="main"
IMAGE="ghcr.io/mushroomhollow/spore-floor:latest"
BUILD="0"
LOCAL_DIR=""
DESTROY="0"
FORCE="0"

APP_DIR="/opt/spore-floor"
CONTAINER_NAME="spore-floor"

die()  { echo "error: $*" >&2; exit 1; }
info() { echo "==> $*"; }

usage() {
  cat <<'HELP'
Spore Floor installer

Creates (optionally) a container and provisions the app into it.

TARGET
  --existing ID      provision this existing container instead of creating one
  --local            provision the machine this script is running on
  --destroy          create only: replace the container if the id is taken
  --force            overwrite a non-empty app dir that is not a git checkout

CONTAINER (create only)
  --ctid N           container id               (default: next free)
  --hostname NAME    hostname                   (default: spore-floor)
  --cores N          vCPUs                      (default: 2)
  --ram MB           memory                     (default: 1024)
  --disk GB          root disk                  (default: 8)
  --storage NAME     Proxmox storage            (default: local-lvm)
  --bridge NAME      network bridge             (default: vmbr0)
  --template NAME    LXC template               (default: debian-13-standard)
  --keyctl           also set keyctl=1 (see NOTES)

NETWORK (create only)
  --ip CIDR          static address, e.g. 10.0.0.50/24   (default: DHCP)
  --gw ADDR          gateway, required with --ip
  --nameserver ADDR  DNS server, required with --ip

APP
  --port N           published port             (default: 8080)
  --image REF        image to run               (default: the published one)
  --build            build from source instead of running the published image
  --local-dir PATH   push this working tree and build it
  --repo URL         repo to clone              (default: the public repo)
  --branch NAME      branch to track            (default: main)

OTHER
  --update           fetch, pull and restart, then exit
  --help             this text

NOTES
  Docker runs inside an LXC with nesting=1 alone. keyctl is only needed for
  keyring-specific workloads, and Proxmox refuses to set any feature flag other
  than nesting unless the caller is root@pam - so on an API-driven deployment
  keyctl is what stops the container being created at all. Hence the opt-in.

  The container flags and the network flags only apply when creating. Against an
  existing container, set its network with pct set, not here.

  --update pulls the image as well as fetching the repo, because the app ships
  inside the image: a reset alone would restart the same build.
HELP
  exit 0
}

# ------------------------------------------------------------------- arguments

while [ $# -gt 0 ]; do
  case "$1" in
    --existing)   EXISTING="$2"; shift 2 ;;
    --local)      LOCAL_MODE="1"; shift ;;
    --destroy)    DESTROY="1"; shift ;;
    --force)      FORCE="1"; shift ;;
    --ctid)       CTID="$2"; shift 2 ;;
    --hostname)   HOSTNAME_="$2"; shift 2 ;;
    --cores)      CORES="$2"; shift 2 ;;
    --ram)        RAM="$2"; shift 2 ;;
    --disk)       DISK="$2"; shift 2 ;;
    --storage)    STORAGE="$2"; shift 2 ;;
    --bridge)     BRIDGE="$2"; shift 2 ;;
    --template)   TEMPLATE="$2"; shift 2 ;;
    --keyctl)     KEYCTL="1"; shift ;;
    --ip)         IP="$2"; shift 2 ;;
    --gw)         GW="$2"; shift 2 ;;
    --nameserver) NS="$2"; shift 2 ;;
    --port)       PORT="$2"; shift 2 ;;
    --image)      IMAGE="$2"; shift 2 ;;
    --build)      BUILD="1"; shift ;;
    --local-dir)  LOCAL_DIR="$2"; shift 2 ;;
    --repo)       REPO_URL="$2"; shift 2 ;;
    --branch)     REPO_BRANCH="$2"; shift 2 ;;
    --update)     UPDATE_ONLY="1"; shift ;;
    --help|-h)    usage ;;
    *)            die "unknown option: $1 (try --help)" ;;
  esac
done

FEATURES="nesting=1"
[ "$KEYCTL" = "1" ] && FEATURES="nesting=1,keyctl=1"

# ------------------------------------------------------------------ pick a mode

if [ -n "$EXISTING" ] && [ "$LOCAL_MODE" = "1" ]; then
  die "--existing and --local are mutually exclusive"
fi

if [ -n "$EXISTING" ]; then
  CTID="$EXISTING"; MODE="existing"
elif [ "$LOCAL_MODE" = "1" ]; then
  MODE="local"
elif command -v pct >/dev/null 2>&1 && command -v pveam >/dev/null 2>&1; then
  MODE="create"
else
  die "not on a Proxmox host (no pct/pveam). Use --existing ID to provision a container, or --local to provision this machine."
fi

# From here on, everything reaches the target through run()/run_sh()/put_tree(),
# so the same provisioning path serves a new container, an existing one and the
# local machine.

run() {                       # run <cmd> [args...]
  if [ "$MODE" = "local" ]; then
    "$@"
  else
    pct exec "$CTID" -- "$@"
  fi
}

run_sh() {                    # run_sh 'shell script'
  if [ "$MODE" = "local" ]; then
    bash -euo pipefail -c "$1"
  else
    pct exec "$CTID" -- bash -euo pipefail -c "$1"
  fi
}

put_tree() {                  # put_tree <local dir> <remote dir>
  run mkdir -p "$2"
  # tar over stdin avoids needing rsync on either side
  tar -C "$1" --exclude=.git --exclude=node_modules -cf - . \
    | { if [ "$MODE" = "local" ]; then tar -C "$2" -xf -;
        else pct exec "$CTID" -- tar -C "$2" -xf -; fi; }
}

if [ "$MODE" = "local" ]; then
  PREFIX=""
else
  PREFIX="pct exec $CTID -- "
fi

# -------------------------------------------------------------------- preflight

case "$MODE" in
  create)   info "target: new container" ;;
  existing) info "target: existing container $CTID" ;;
  local)    info "target: this machine" ;;
esac

if [ "$UPDATE_ONLY" = "1" ] && [ "$MODE" = "create" ]; then
  die "--update needs --existing ID or --local to say what to update"
fi

# --destroy only means anything while creating; silently ignoring it would be the
# worst possible answer for a flag whose whole purpose is to remove something
if [ "$DESTROY" = "1" ] && [ "$MODE" != "create" ]; then
  die "--destroy only applies when creating a container. To remove one, use pct destroy."
fi

if [ -n "$IP" ] && [ -z "$GW" ]; then
  die "--ip needs --gw: a static address with no gateway routes nowhere"
fi
# an error rather than a warning: with a static address and no nameserver nothing
# supplies DNS, so the create path cannot get past its own connectivity check
if [ -n "$IP" ] && [ -z "$NS" ]; then
  die "--ip needs --nameserver: a static address does not get DNS from DHCP, so the container could not resolve anything"
fi

if [ -n "$LOCAL_DIR" ]; then
  [ -f "$LOCAL_DIR/docker-compose.yml" ] || die "--local-dir has no docker-compose.yml: $LOCAL_DIR"
  info "source: local checkout $LOCAL_DIR (will build)"
  BUILD="1"
fi

# --------------------------------------------------------- create the container

if [ "$MODE" = "create" ]; then
  [ "$(id -u)" -eq 0 ] || die "creating a container needs root on the Proxmox host"

  if [ -z "$CTID" ]; then
    CTID="$(pvesh get /cluster/nextid)"
  fi

  if pct status "$CTID" >/dev/null 2>&1; then
    if [ "$DESTROY" = "1" ]; then
      info "destroying existing container $CTID"
      pct stop "$CTID" >/dev/null 2>&1 || true
      pct destroy "$CTID" --purge
    else
      die "container $CTID already exists - pass --destroy to replace it, --ctid to pick another, or --existing $CTID to just provision it"
    fi
  fi

  info "container id: $CTID"
  info "refreshing the template list"
  pveam update >/dev/null

  TEMPLATE_PATH="$(pveam available --section system \
    | awk -v t="$TEMPLATE" '$2 ~ t { print $2 }' | sort | tail -n1)"
  [ -n "$TEMPLATE_PATH" ] || die "no template matching '$TEMPLATE' - see 'pveam available --section system'"

  if pveam list "$STORAGE" 2>/dev/null | grep -q "$TEMPLATE_PATH"; then
    info "template already on $STORAGE: $TEMPLATE_PATH"
  else
    info "downloading $TEMPLATE_PATH to $STORAGE"
    pveam download "$STORAGE" "$TEMPLATE_PATH"
  fi

  if [ -n "$IP" ]; then
    NET0="name=eth0,bridge=$BRIDGE,ip=$IP,gw=$GW"
    info "network: static $IP via $GW"
  else
    NET0="name=eth0,bridge=$BRIDGE,ip=dhcp"
    info "network: DHCP"
  fi

  info "creating container (features: $FEATURES)"
  pct create "$CTID" "$STORAGE:vztmpl/$TEMPLATE_PATH" \
    --hostname "$HOSTNAME_" \
    --cores "$CORES" \
    --memory "$RAM" \
    --swap "$RAM" \
    --rootfs "$STORAGE:$DISK" \
    --net0 "$NET0" \
    --unprivileged 1 \
    --features "$FEATURES" \
    --onboot 1 \
    --start 0 >/dev/null

  [ -n "$NS" ] && pct set "$CTID" --nameserver "$NS"

  info "starting container"
  pct start "$CTID"

  info "waiting for network"
  for i in $(seq 1 60); do
    if pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1; then
      break
    fi
    [ "$i" -eq 60 ] && die "container has no working DNS after 60s"
    sleep 1
  done
elif [ "$MODE" = "existing" ]; then
  pct status "$CTID" >/dev/null 2>&1 || die "container $CTID does not exist"
  [ "$(pct status "$CTID" | awk '{print $2}')" = "running" ] \
    || die "container $CTID is not running - start it first"
fi

# ------------------------------------------------------- what is in the app dir

# one of: checkout (a git clone), empty, missing, foreign (something we did not
# create). The distinction decides whether it is safe to clone over.
app_dir_state() {
  run_sh "if [ -d '$APP_DIR/.git' ]; then echo checkout
          elif [ ! -e '$APP_DIR' ]; then echo missing
          elif [ -z \"\$(ls -A '$APP_DIR' 2>/dev/null)\" ]; then echo empty
          else echo foreign; fi" 2>/dev/null || echo missing
}

# `fetch + reset`, never `pull`: a --depth 1 clone cannot pull once upstream
# history has been rewritten, and the error gives no hint that reset is the fix
sync_checkout() {
  run_sh "cd '$APP_DIR'
    git fetch --depth 1 origin '$REPO_BRANCH'
    git reset --hard FETCH_HEAD
    git log --oneline -1"
}

# the app is four files inside the image, so a restart alone would relaunch the
# same build - the pull is the part that actually updates anything
compose_up() {
  if [ "$BUILD" = "1" ]; then
    info "building from source and starting"
    run_sh "cd '$APP_DIR' && SPORE_FLOOR_PORT=$PORT docker compose up -d --build"
  else
    # CI already built and published this; running the built artifact is both
    # faster and the thing that was actually validated
    info "pulling $IMAGE"
    run_sh "cd '$APP_DIR' && SPORE_FLOOR_IMAGE='$IMAGE' SPORE_FLOOR_PORT=$PORT docker compose pull"
    info "starting"
    run_sh "cd '$APP_DIR' && SPORE_FLOOR_IMAGE='$IMAGE' SPORE_FLOOR_PORT=$PORT docker compose up -d"
  fi
}

# what the container is actually running, not what we asked for
running_image() {
  run_sh "docker inspect --format '{{.Config.Image}}' '$CONTAINER_NAME' 2>/dev/null || true" \
    2>/dev/null | head -n1 || true
}

# the address to print: the one we just configured, or the target's own
target_address() {
  if [ -n "$IP" ]; then
    echo "${IP%%/*}"
  elif [ "$MODE" = "local" ]; then
    hostname -I 2>/dev/null | awk '{print $1}'
  else
    pct exec "$CTID" -- hostname -I 2>/dev/null | awk '{print $1}'
  fi
}

# --------------------------------------------------------------- update only

if [ "$UPDATE_ONLY" = "1" ]; then
  info "updating $APP_DIR to the latest $REPO_BRANCH"
  [ "$(app_dir_state)" = "checkout" ] \
    || die "$APP_DIR is not a git checkout - nothing to update"

  sync_checkout
  compose_up

  echo
  echo " Spore Floor updated"
  echo
  echo "   address   : http://$(target_address):$PORT/"
  echo "   running   : $(running_image)"
  exit 0
fi

# ---------------------------------------------------------------- provisioning

info "installing Docker and git"
run_sh '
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

# ------------------------------------------------------------------- get files

if [ -n "$LOCAL_DIR" ]; then
  info "pushing $LOCAL_DIR into $APP_DIR"
  put_tree "$LOCAL_DIR" "$APP_DIR"
else
  case "$(app_dir_state)" in
    checkout)
      info "updating the existing checkout"
      sync_checkout
      ;;
    empty|missing)
      info "cloning $REPO_URL ($REPO_BRANCH)"
      run_sh "rm -rf '$APP_DIR'
        git clone --depth 1 --branch '$REPO_BRANCH' '$REPO_URL' '$APP_DIR'"
      ;;
    *)
      # e.g. a --local-dir install, or an operator's own .env or compose
      # override living beside the compose file. Deleting those silently would
      # be data loss.
      if [ "$FORCE" != "1" ]; then
        die "$APP_DIR exists and is not a git checkout, and is not empty.
       That is where a --local-dir install or your own .env or compose override
       would live, so it was left alone. Move it aside, or pass --force to
       replace it."
      fi
      info "--force: replacing $APP_DIR"
      run_sh "rm -rf '$APP_DIR'
        git clone --depth 1 --branch '$REPO_BRANCH' '$REPO_URL' '$APP_DIR'"
      ;;
  esac
fi

# ---------------------------------------------------------------------- run it

compose_up

# --------------------------------------------------------------------- report

ADDR="$(target_address)"

echo
echo "--------------------------------------------------------------"
echo " Spore Floor is running"
echo
[ "$MODE" = "local" ] || echo "   container : $CTID  ($HOSTNAME_)"
echo "   address   : http://${ADDR:-<address>}:$PORT/"
echo "   app dir   : $APP_DIR"
if [ "$BUILD" = "1" ]; then
  echo "   source    : built from source"
else
  echo "   source    : $IMAGE"
fi
echo "   running   : $(running_image)"
echo
echo "   logs      : ${PREFIX}docker compose -f $APP_DIR/docker-compose.yml logs -f"
echo "   stop      : ${PREFIX}docker compose -f $APP_DIR/docker-compose.yml down"
# the container exists by now whichever way we got here, so the update hint is
# always the --existing form (or --local when there is no container)
if [ "$MODE" = "local" ]; then
  echo "   update    : $0 --update --local"
else
  echo "   update    : $0 --update --existing $CTID"
fi
echo "--------------------------------------------------------------"
