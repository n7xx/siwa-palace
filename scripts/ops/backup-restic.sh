#!/bin/sh
# Long-running daily encrypted backup service (not one-shot).
#
# Runs forever under compose `restart: unless-stopped`: sleeps until
# 03:15 Africa/Cairo, then pg_dump (SELECT-only siwa_backup) + a source
# database fingerprint (counts + per-table SHA-256, no row data) +
# /storage go into one restic snapshot on Cloudflare R2. Retention is
# 30 daily / 12 weekly with prune. The success heartbeat is written
# only after dump, fingerprint, upload, prune and check all succeed;
# the monitor alerts when it is older than 26 hours. A failed run
# retries after one hour instead of waiting a full day, and a fresh
# container runs immediately when the heartbeat is missing or stale,
# so a deploy can never silently skip a day.
#
# Every external step runs under `timeout` (busybox, in the alpine
# image): a hung pg_dump/restic must fail so the hourly retry and the
# 26h heartbeat alert can do their job instead of blocking forever.
# BACKUP_RUN_ONCE=1 runs a single backup and exits (operator drills).
# Directory overrides exist for stubbed tests; production uses defaults.
set -eu
log(){ printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die(){ log "ERROR: $*" >&2; exit 1; }
for v in POSTGRES_DB PGPASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY RESTIC_PASSWORD RESTIC_REPOSITORY; do
  eval "value=\${$v:-}"; [ -n "$value" ] || die "$v is required"
done
case "$POSTGRES_DB" in *[!a-z0-9_]*|"") die "POSTGRES_DB must be a plain database name";; esac
BACKUP_TAG="${BACKUP_TAG:-siwa-palace-staging}"
case "$BACKUP_TAG" in siwa-palace-staging|siwa-palace-production) ;; *) die "BACKUP_TAG must be siwa-palace-staging or siwa-palace-production";; esac
BACKUP_WORK_DIR="${BACKUP_WORK_DIR:-/backups}"
STORAGE_DIR="${STORAGE_DIR:-/storage}"
MONITOR_STATE_DIR="${MONITOR_STATE_DIR:-/monitor-state}"
FINGERPRINT_SCRIPT="${FINGERPRINT_SCRIPT:-/ops/db-fingerprint.sh}"
[ -f "$FINGERPRINT_SCRIPT" ] || die "fingerprint script missing: $FINGERPRINT_SCRIPT"
command -v pg_dump >/dev/null || die "pg_dump missing"
if ! command -v restic >/dev/null; then apk add --no-cache restic tzdata >/dev/null; fi

# Every step is checked explicitly: this function is called in a
# conditional in the loop, where `set -e` does not abort on failure,
# so without `|| return 1` a failed upload could still write the
# success heartbeat and hide a missing backup for a day.
run_backup(){
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  dump="$BACKUP_WORK_DIR/siwa-$ts.dump"
  fingerprint="$BACKUP_WORK_DIR/siwa-$ts.fingerprint.txt"
  mkdir -p "$BACKUP_WORK_DIR" "$MONITOR_STATE_DIR" || return 1
  # Fingerprint first, immediately before the dump. Each is internally
  # consistent; exact restore comparison assumes no writes land between
  # the two (true for the 03:15 window and for quiesced drills). The
  # password travels via PGPASSWORD, never inside the URL.
  {
    printf '# siwa-fingerprint-v1 tag=%s captured=%s\n' "$BACKUP_TAG" "$ts"
    FINGERPRINT_DATABASE_URL="postgresql://siwa_backup@db:5432/$POSTGRES_DB" \
      sh "$FINGERPRINT_SCRIPT"
  } > "$fingerprint.tmp" || { rm -f "$fingerprint.tmp"; return 1; }
  grep -q '^table=' "$fingerprint.tmp" || { rm -f "$fingerprint.tmp"; log "ERROR: fingerprint has no table lines"; return 1; }
  mv "$fingerprint.tmp" "$fingerprint" || return 1
  timeout 3600 pg_dump -h db -U siwa_backup -d "$POSTGRES_DB" -Fc \
    --lock-wait-timeout=60s -f "$dump.tmp" \
    || { rm -f "$dump.tmp" "$fingerprint"; return 1; }
  mv "$dump.tmp" "$dump" || { rm -f "$fingerprint"; return 1; }
  timeout 600 restic snapshots >/dev/null 2>&1 || timeout 600 restic init || { rm -f "$dump" "$fingerprint"; return 1; }
  timeout 7200 restic backup --tag "$BACKUP_TAG" "$dump" "$fingerprint" "$STORAGE_DIR" \
    || { rm -f "$dump" "$fingerprint"; return 1; }
  # Group by tags only: the dump filename carries a timestamp and the
  # container hostname changes on recreate, so the default host+paths
  # grouping would put every snapshot in its own group and retention
  # would keep them all. --prune reclaims the forgotten data; without
  # it forget only removes snapshot references.
  timeout 3600 restic forget --prune --group-by tags --keep-daily 30 --keep-weekly 12 --tag "$BACKUP_TAG" \
    || { rm -f "$dump" "$fingerprint"; return 1; }
  timeout 3600 restic check --read-data-subset=5% || { rm -f "$dump" "$fingerprint"; return 1; }
  timeout 600 restic snapshots --tag "$BACKUP_TAG" || { rm -f "$dump" "$fingerprint"; return 1; }
  date -u +%Y-%m-%dT%H:%M:%SZ > "$MONITOR_STATE_DIR/backup-success.txt.tmp" || return 1
  mv "$MONITOR_STATE_DIR/backup-success.txt.tmp" "$MONITOR_STATE_DIR/backup-success.txt" || return 1
  date -u +%s > "$MONITOR_STATE_DIR/backup-success.epoch.tmp" || return 1
  mv "$MONITOR_STATE_DIR/backup-success.epoch.tmp" "$MONITOR_STATE_DIR/backup-success.epoch" || return 1
  rm -f "$dump" "$fingerprint"
  log "BACKUP_OK tag=$BACKUP_TAG fingerprint=included"
}

if [ "${BACKUP_RUN_ONCE:-}" = "1" ]; then run_backup; exit 0; fi

# Stop promptly on docker stop instead of sleeping through SIGTERM.
sleep_pid=""
trap 'log "backup service stopping"; [ -n "$sleep_pid" ] && kill "$sleep_pid" 2>/dev/null; exit 0' TERM INT
sleep_bounded(){
  sleep "$1" & sleep_pid=$!
  wait "$sleep_pid" || true
  sleep_pid=""
}
heartbeat_stale(){
  hb="$MONITOR_STATE_DIR/backup-success.epoch"
  [ -f "$hb" ] || return 0
  last=$(cat "$hb" 2>/dev/null) || return 0
  case "$last" in *[!0-9]*|"") return 0;; esac
  [ $(( $(date -u +%s) - last )) -gt 93600 ]
}
if heartbeat_stale; then
  log "heartbeat missing or older than 26h; running backup now"
  until run_backup; do
    log "ERROR: startup backup failed; retrying in 3600s"
    sleep_bounded 3600
  done
fi
# Daily 03:15 Africa/Cairo. Sleep in bounded chunks and recompute after
# clock/timezone changes; a failed run retries after one hour and the
# monitor alerts when the success heartbeat is older than 26 hours.
while :; do
  now=$(TZ=Africa/Cairo date +%s)
  today=$(TZ=Africa/Cairo date +%Y-%m-%d)
  target=$(TZ=Africa/Cairo date -d "$today 03:15:00" +%s)
  if [ "$target" -le "$now" ]; then
    # BusyBox date (postgres:18-alpine) rejects GNU relative-day syntax and
    # the failure crash-looped the service after BACKUP_OK (live
    # 2026-12-17). Derive tomorrow's Cairo date from epoch arithmetic,
    # then re-anchor to 03:15 local so DST shifts stay correct.
    tomorrow=$(TZ=Africa/Cairo date -d "@$((now + 86400))" +%Y-%m-%d)
    target=$(TZ=Africa/Cairo date -d "$tomorrow 03:15:00" +%s)
  fi
  delay=$((target-now)); log "next backup in ${delay}s"
  while [ "$delay" -gt 0 ]; do chunk=3600; [ "$delay" -lt "$chunk" ] && chunk=$delay; sleep_bounded "$chunk"; delay=$((delay-chunk)); done
  until run_backup; do
    log "ERROR: scheduled backup failed; retrying in 3600s"
    sleep_bounded 3600
  done
done
