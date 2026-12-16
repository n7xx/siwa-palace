#!/bin/sh
# Siwa Palace database + storage backup.
#
# Creates one timestamped directory under BACKUP_DIR containing:
#   database.dump      pg_dump custom format, taken as the SELECT-only
#                      siwa_backup role (BACKUP_DATABASE_URL)
#   storage.tar.gz     private storage volume contents (optional)
#   manifest.txt       sha256 + byte size per artifact, plus metadata
#
# Optional encryption: set BACKUP_AGE_RECIPIENT (age public key) or
# BACKUP_GPG_RECIPIENT (gpg key id). When set, artifacts are encrypted
# and the plaintext copies are removed. Encryption is never silently
# skipped: if a recipient is set but the tool is missing, this fails.
#
# This script never uploads anywhere and never deletes anything except
# its own plaintext artifacts after successful encryption, and, only
# when BACKUP_PRUNE=1, its own siwa-backup-* directories older than
# RETENTION_DAYS inside BACKUP_DIR. Copying backups off the VPS is a
# separate operator step (see docs/operations.md).
#
# Required environment:
#   BACKUP_DIR            directory that receives siwa-backup-<ts>/
#   BACKUP_DATABASE_URL   postgres URL for the siwa_backup role
# Optional:
#   STORAGE_DIR           storage volume path to archive
#   BACKUP_AGE_RECIPIENT  age recipient public key
#   BACKUP_GPG_RECIPIENT  gpg recipient key id
#   BACKUP_PRUNE=1        enable retention pruning (default off)
#   RETENTION_DAYS        prune age in days (default 14)
#   DRY_RUN=1             print the plan, change nothing
set -eu

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

[ -n "${BACKUP_DIR:-}" ] || die "BACKUP_DIR is required"
[ -n "${BACKUP_DATABASE_URL:-}" ] || die "BACKUP_DATABASE_URL is required (siwa_backup role)"

case "$BACKUP_DATABASE_URL" in
  *siwa_runtime*|*siwa_migrator*)
    die "BACKUP_DATABASE_URL must use the SELECT-only siwa_backup role, not runtime/migrator"
    ;;
esac

if [ -n "${BACKUP_AGE_RECIPIENT:-}" ] && [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
  die "set only one of BACKUP_AGE_RECIPIENT and BACKUP_GPG_RECIPIENT"
fi

TS="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$BACKUP_DIR/siwa-backup-$TS"

if [ "${DRY_RUN:-}" = "1" ]; then
  log "DRY_RUN destination=$DEST storage=${STORAGE_DIR:-none} encryption=$([ -n "${BACKUP_AGE_RECIPIENT:-}" ] && echo age || ([ -n "${BACKUP_GPG_RECIPIENT:-}" ] && echo gpg || echo none)) prune=${BACKUP_PRUNE:-0}"
  exit 0
fi

if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
  command -v age >/dev/null 2>&1 || die "BACKUP_AGE_RECIPIENT set but age is not installed"
fi
if [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
  command -v gpg >/dev/null 2>&1 || die "BACKUP_GPG_RECIPIENT set but gpg is not installed"
fi
command -v pg_dump >/dev/null 2>&1 || die "pg_dump is not installed (run inside the postgres:18 image)"
command -v sha256sum >/dev/null 2>&1 || die "sha256sum is not installed"

mkdir -p "$DEST"
chmod 700 "$DEST"
# Never leave a half-written backup looking complete: the manifest is
# written last, and verify-backup.sh refuses directories without it.
# On failure set -e stops the script; the partial directory has no
# manifest.txt, so verify-backup.sh will refuse it.

START="$(date +%s)"
log "pg_dump starting"
pg_dump --dbname="$BACKUP_DATABASE_URL" --format=custom --no-owner \
  --file="$DEST/database.dump.tmp"
mv "$DEST/database.dump.tmp" "$DEST/database.dump"
log "pg_dump done bytes=$(wc -c < "$DEST/database.dump" | tr -d ' ')"

if [ -n "${STORAGE_DIR:-}" ]; then
  [ -d "$STORAGE_DIR" ] || die "STORAGE_DIR does not exist: $STORAGE_DIR"
  log "storage archive starting"
  tar -czf "$DEST/storage.tar.gz.tmp" -C "$STORAGE_DIR" .
  mv "$DEST/storage.tar.gz.tmp" "$DEST/storage.tar.gz"
  log "storage archive done bytes=$(wc -c < "$DEST/storage.tar.gz" | tr -d ' ')"
fi

encrypt_file() {
  file="$1"
  if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
    age -r "$BACKUP_AGE_RECIPIENT" -o "$file.age" "$file"
    rm "$file"
    log "encrypted $(basename "$file") with age"
  elif [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
    gpg --batch --yes --trust-model always --encrypt \
      --recipient "$BACKUP_GPG_RECIPIENT" --output "$file.gpg" "$file"
    rm "$file"
    log "encrypted $(basename "$file") with gpg"
  fi
}

encrypt_file "$DEST/database.dump"
if [ -f "$DEST/storage.tar.gz" ]; then
  encrypt_file "$DEST/storage.tar.gz"
fi

{
  printf 'created_at=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'format=siwa-backup-v1\n'
  printf 'encryption=%s\n' "$([ -n "${BACKUP_AGE_RECIPIENT:-}" ] && echo age || ([ -n "${BACKUP_GPG_RECIPIENT:-}" ] && echo gpg || echo none))"
  for f in "$DEST"/*; do
    [ -f "$f" ] || continue
    name="$(basename "$f")"
    [ "$name" = "manifest.txt" ] && continue
    hash="$(sha256sum "$f" | cut -d' ' -f1)"
    bytes="$(wc -c < "$f" | tr -d ' ')"
    printf 'file=%s sha256=%s bytes=%s\n' "$name" "$hash" "$bytes"
  done
} > "$DEST/manifest.txt.tmp"
mv "$DEST/manifest.txt.tmp" "$DEST/manifest.txt"
chmod 600 "$DEST"/*

END="$(date +%s)"
log "backup complete destination=$DEST duration_seconds=$((END - START))"

if [ "${BACKUP_PRUNE:-}" = "1" ]; then
  DAYS="${RETENTION_DAYS:-14}"
  case "$DAYS" in *[!0-9]*|"") die "RETENTION_DAYS must be a positive integer" ;; esac
  log "pruning siwa-backup-* older than $DAYS days in $BACKUP_DIR"
  find "$BACKUP_DIR" -maxdepth 1 -type d -name 'siwa-backup-*' \
    -mtime "+$DAYS" -print -exec rm -rf {} +
fi
