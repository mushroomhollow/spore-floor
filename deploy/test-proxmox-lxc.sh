#!/usr/bin/env bash
#
# Tests for proxmox-lxc.sh that need no Proxmox host and no root.
#
#   ./deploy/test-proxmox-lxc.sh
#
# It puts stubs for pct/pveam/pvesh/id early on PATH, so the installer runs
# end to end and does nothing real, then asserts on the commands it built.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
INSTALLER="$HERE/proxmox-lxc.sh"
[ -x "$INSTALLER" ] || { echo "cannot find proxmox-lxc.sh next to this script"; exit 1; }

STUB="$(mktemp -d)"
LOG="$STUB/calls.log"
export LOG
trap 'rm -rf "$STUB"' EXIT

PASS=0
FAIL=0
ok()   { PASS=$((PASS+1)); printf '  ok   %s\n' "$1"; }
bad()  { FAIL=$((FAIL+1)); printf '  FAIL %s\n' "$1"; }
check(){ if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (want: $3 / got: $2)"; fi; }
has()  { if grep -qF -- "$2" <<<"$1"; then ok "$3"; else bad "$3 (missing: $2)"; fi; }
hasnt(){ if grep -qF -- "$2" <<<"$1"; then bad "$3 (unexpected: $2)"; else ok "$3"; fi; }

# --- stubs -------------------------------------------------------------------
# STUB_EXISTS=1  -> pct status succeeds (container exists)
# STUB_CHECKOUT=1 -> the app dir is already a git checkout
cat > "$STUB/pvesh" <<'EOF'
#!/usr/bin/env bash
echo "pvesh $*" >> "$LOG"; echo 210
EOF

cat > "$STUB/pveam" <<'EOF'
#!/usr/bin/env bash
echo "pveam $*" >> "$LOG"
case "$1" in
  available) echo "system debian-13-standard_13.6-1_amd64.tar.zst"
             echo "system debian-12-standard_12.12-1_amd64.tar.zst" ;;
  *) : ;;
esac
EOF

cat > "$STUB/pct" <<'EOF'
#!/usr/bin/env bash
echo "pct $*" >> "$LOG"
case "$1" in
  status) [ "${STUB_EXISTS:-0}" = "1" ] && { echo "status: running"; exit 0; }
          exit 1 ;;
  exec) shift 2
        case "$1" in
          getent) exit 0 ;;
          test)   [ "${STUB_CHECKOUT:-0}" = "1" ] && exit 0; exit 1 ;;
          *) exit 0 ;;
        esac ;;
esac
exit 0
EOF

# creating a container demands root; report uid 0 so the create branch is reachable
cat > "$STUB/id" <<'EOF'
#!/usr/bin/env bash
[ "${1:-}" = "-u" ] && { echo 0; exit 0; }
exec /usr/bin/id "$@"
EOF
chmod +x "$STUB"/*

runner() {                       # runner <env assignments...> -- <installer args...>
  : > "$LOG"
  local envs=()
  while [ "$1" != "--" ]; do envs+=("$1"); shift; done
  shift
  env PATH="$STUB:$PATH" "${envs[@]}" bash "$INSTALLER" "$@" > "$STUB/out.txt" 2>&1
  echo $?                        # caller reads the exit code from stdout
}
OUT="$(cat "$STUB/out.txt" 2>/dev/null || true)"

echo "static addressing"
rc=$(runner -- --ctid 210 --ip 10.0.0.50/24 --gw 10.0.0.1 --nameserver 10.0.0.1)
check "exits 0" "$rc" "0"
CALLS="$(cat "$LOG")"; OUT="$(cat "$STUB/out.txt")"
has "$CALLS" "ip=10.0.0.50/24,gw=10.0.0.1" "net0 carries the static address and gateway"
has "$CALLS" "--nameserver 10.0.0.1"       "nameserver is set, since DHCP is not there to do it"
has "$OUT"   "http://10.0.0.50:8080/"      "summary shows the static address, not a DHCP one"

echo "container features"
has "$CALLS" "--features nesting=1 " "nesting alone by default"
hasnt "$CALLS" "keyctl"              "keyctl is not set by default"
rc=$(runner -- --ctid 211 --keyctl)
has "$(cat "$LOG")" "--features nesting=1,keyctl=1" "--keyctl opts in"

echo "template and network defaults"
rc=$(runner -- --ctid 212)
CALLS="$(cat "$LOG")"
has "$CALLS" "debian-13-standard"     "defaults to the Debian 13 template"
has "$CALLS" "ip=dhcp"                "no --ip means DHCP"

echo "source and build"
has "$CALLS" "docker compose pull"    "pulls the published image"
hasnt "$CALLS" "--build"              "does not build by default"
rc=$(runner -- --ctid 213 --build)
CALLS="$(cat "$LOG")"
has "$CALLS" "docker compose up -d --build" "--build builds from source"

echo "existing container"
rc=$(runner STUB_EXISTS=1 -- --existing 201)
CALLS="$(cat "$LOG")"
check "exits 0" "$rc" "0"
hasnt "$CALLS" "pct create"           "does not create a container"
hasnt "$CALLS" "pveam"                "does not touch templates"
has "$CALLS"   "pct exec 201"         "provisions the existing container"

echo "re-provisioning"
rc=$(runner STUB_EXISTS=1 STUB_CHECKOUT=1 -- --existing 201)
CALLS="$(cat "$LOG")"
hasnt "$CALLS" "git clone"            "does not re-clone an existing checkout"
has "$CALLS"   "git fetch --depth 1"  "fetches instead"

echo "update path"
rc=$(runner STUB_EXISTS=1 STUB_CHECKOUT=1 -- --existing 201 --update)
CALLS="$(cat "$LOG")"
check "exits 0" "$rc" "0"
has   "$CALLS" "git fetch --depth 1 origin 'main'" "fetches the branch"
has   "$CALLS" "git reset --hard FETCH_HEAD"       "resets, so a rewritten history still works"
hasnt "$CALLS" "git pull"                          "never pulls (a shallow clone cannot)"
hasnt "$CALLS" "pct create"                        "does not create anything"

echo "validation"
for spec in "--ip 10.0.0.5/24:needs --gw" \
            "--existing 1 --local:mutually exclusive" \
            "--nope:unknown option" \
            "--update:needs --existing"; do
  args="${spec%%:*}"; want="${spec##*:}"
  rc=$(runner STUB_EXISTS=1 -- $args)
  if [ "$rc" != "0" ] && grep -qi -- "$want" "$STUB/out.txt"; then
    ok "rejects '$args'"
  else
    bad "rejects '$args' (exit $rc)"
  fi
done

echo
echo "passed $PASS, failed $FAIL"
[ "$FAIL" -eq 0 ]
