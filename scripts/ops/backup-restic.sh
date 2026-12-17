#!/bin/sh
set -eu
log(){ printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die(){ log "ERROR: $*" >&2; exit 1; }
for v in POSTGRES_DB PGPASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY RESTIC_PASSWORD RESTIC_REPOSITORY; do
  eval "value=\${$v:-}"; [ -n "$value" ] || die "$v is required"
done
BACKUP_TAG="${BACKUP_TAG:-siwa-palace-staging}"
case "$BACKUP_TAG" in siwa-palace-staging|siwa-palace-production) ;; *) die "BACKUP_TAG must be siwa-palace-staging or siwa-palace-production";; esac
command -v pg_dump >/dev/null || die "pg_dump missing"
if ! command -v restic >/dev/null; then apk add --no-cache restic tzdata >/dev/null; fi
run_backup(){
  ts=$(date -u +%Y%m%dT%H%M%SZ); dump="/backups/siwa-$ts.dump"
  mkdir -p /backups
  pg_dump -h db -U siwa_backup -d "$POSTGRES_DB" -Fc -f "$dump.tmp"
  mv "$dump.tmp" "$dump"
  restic snapshots >/dev/null 2>&1 || restic init
  restic backup --tag "$BACKUP_TAG" "$dump" /storage
  # Group by tags only: the dump filename carries a timestamp and the
  # container hostname changes on recreate, so the default host+paths
  # grouping would put every snapshot in its own group and retention
  # would keep them all. --prune reclaims the forgotten data; without
  # it forget only removes snapshot references.
  restic forget --prune --group-by tags --keep-daily 30 --keep-weekly 12 --tag "$BACKUP_TAG"
  restic check --read-data-subset=5%
  restic snapshots --tag "$BACKUP_TAG"
  date -u +%Y-%m-%dT%H:%M:%SZ > /monitor-state/backup-success.txt.tmp
  mv /monitor-state/backup-success.txt.tmp /monitor-state/backup-success.txt
  rm -f "$dump"
  log "BACKUP_OK"
}
if [ "${BACKUP_RUN_ONCE:-}" = "1" ]; then run_backup; exit 0; fi
# Daily 03:15 Africa/Cairo. Sleep in bounded chunks and recompute after
# clock/timezone changes; a failed run retries next day and monitor alerts
# when the success heartbeat is older than 26 hours.
while :; do
  now=$(TZ=Africa/Cairo date +%s)
  today=$(TZ=Africa/Cairo date +%Y-%m-%d)
  target=$(TZ=Africa/Cairo date -d "$today 03:15:00" +%s)
  [ "$target" -gt "$now" ] || target=$(TZ=Africa/Cairo date -d "$today 03:15:00 +1 day" +%s)
  delay=$((target-now)); log "next backup in ${delay}s"
  while [ "$delay" -gt 0 ]; do chunk=3600; [ "$delay" -lt "$chunk" ] && chunk=$delay; sleep "$chunk"; delay=$((delay-chunk)); done
  run_backup || log "ERROR: scheduled backup failed"
done
