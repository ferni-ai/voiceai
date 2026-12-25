#!/bin/zsh
# Run a heavy check (tsc, vitest beyond 1–2 files, pre-commit, quality:arch)
# under a machine-wide lock with two slots, so parallel agents don't fill the
# disk. On 2026-10-15 several agents running tsc (about 3 GB each) and wide
# vitest pools at once took free disk from 27 GB to 0 within minutes.
#
#   scripts/agents/heavy.sh <label> <command...>
#   e.g. scripts/agents/heavy.sh memory zsh -c 'pnpm typecheck && sh .husky/pre-commit'
#
# It waits for a free slot (and for at least $HEAVY_MIN_FREE_GB of disk),
# writes pid and owner files, reclaims wedged slots whose owning PID is no
# longer alive (e.g. after SIGKILL/OOM), and releases only its own slot on
# exit. Never remove a lock directory by hand while its owner PID is alive.
D=${HEAVY_LOCK_DIR:-${TMPDIR:-/tmp}/voiceai-heavy}
MIN=${HEAVY_MIN_FREE_GB:-8}
POLL=${HEAVY_POLL_SECONDS:-10}
STALE_UNINIT_SECONDS=${HEAVY_STALE_UNINIT_SECONDS:-15}
RECLAIM_LOCK_TTL_SECONDS=${HEAVY_RECLAIM_LOCK_TTL_SECONDS:-60}
mkdir -p "$D"
label=$1; shift
me="$$:$label"
L=""

pid_alive() {
  local p=$1
  [[ "$p" == <-> ]] && [ "$p" -gt 0 ] || return 1
  kill -0 "$p" 2>/dev/null && return 0
  # EPERM means the PID exists under another user; confirm with ps before treating as dead.
  ps -p "$p" >/dev/null 2>&1
}

dir_mtime() {
  local val
  # Try GNU stat (-c %Y) first: on GNU/Linux, `stat -f` means --file-system and exits 0.
  val=$(stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null)
  [[ "$val" == <-> ]] && print -r -- "$val" || print -r -- 0
}

reclaim_if_stale() {
  local slot_dir=$1
  local slot_name=$(basename "$slot_dir")
  local reclaim_lock="$D/.reclaim.${slot_name}.lock"

  # Serialize check-then-reclaim per slot so two waiters cannot race and steal
  # a freshly acquired live slot.
  if ! mkdir "$reclaim_lock" 2>/dev/null; then
    local lock_mtime now
    lock_mtime=$(dir_mtime "$reclaim_lock")
    now=$(date +%s)
    # Fail closed if mtime cannot be read (0) or lock is within its TTL.
    if [ "$lock_mtime" -eq 0 ] || [ $((now - lock_mtime)) -lt "$RECLAIM_LOCK_TTL_SECONDS" ]; then
      return 1
    fi
    local expired_lock="$D/.reclaim-expired.${slot_name}.$$"
    if mv "$reclaim_lock" "$expired_lock" 2>/dev/null; then
      rm -rf "$expired_lock" 2>/dev/null
    fi
    mkdir "$reclaim_lock" 2>/dev/null || return 1
  fi

  local rc=1
  if [ ! -d "$slot_dir" ]; then
    rc=0
  else
    local owner_pid=""
    if [ -f "$slot_dir/pid" ]; then
      owner_pid=$(cat "$slot_dir/pid" 2>/dev/null)
    elif [ -f "$slot_dir/owner" ]; then
      owner_pid=$(cut -d: -f1 "$slot_dir/owner" 2>/dev/null)
    fi

    local stale_ok=0
    if [ -n "$owner_pid" ]; then
      if ! pid_alive "$owner_pid"; then
        stale_ok=1
      fi
    else
      # Slot exists without pid/owner yet (e.g. sibling just called mkdir): wait out
      # grace window, and fail closed if mtime cannot be determined (0).
      local mtime now
      mtime=$(dir_mtime "$slot_dir")
      now=$(date +%s)
      if [ "$mtime" -gt 0 ] && [ $((now - mtime)) -ge "$STALE_UNINIT_SECONDS" ]; then
        stale_ok=1
      fi
    fi

    if [ "$stale_ok" -eq 1 ]; then
      local stale="$D/.reclaim.${slot_name}.$$"
      if mv "$slot_dir" "$stale" 2>/dev/null; then
        rm -rf "$stale" 2>/dev/null
        rc=0
      fi
    fi
  fi

  rmdir "$reclaim_lock" 2>/dev/null || rm -rf "$reclaim_lock" 2>/dev/null
  return "$rc"
}

while [ -z "$L" ]; do
  free=$(df -Pk / | awk 'NR==2{print int($4/1048576)}')
  if [ "$free" -ge "$MIN" ]; then
    for s in slot1 slot2; do
      if mkdir "$D/$s" 2>/dev/null; then
        L="$D/$s"
        break
      elif [ -d "$D/$s" ] && reclaim_if_stale "$D/$s"; then
        if mkdir "$D/$s" 2>/dev/null; then
          L="$D/$s"
          break
        fi
      fi
    done
  fi
  [ -z "$L" ] && sleep "$POLL"
done
print -r -- "$$" > "$L/pid"
print -r -- "$me $(date +%T)" > "$L/owner"
release() {
  if [ -n "$L" ] && [ -f "$L/pid" ] && [ "$(cat "$L/pid" 2>/dev/null)" = "$$" ]; then
    rm -f "$L/pid" "$L/owner" && rmdir "$L" 2>/dev/null
  fi
}
trap release EXIT INT TERM
"$@"
