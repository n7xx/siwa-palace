#!/bin/sh
# Verify one backup directory produced by backup.sh:
#   - manifest.txt exists (a directory without it is incomplete)
#   - every listed file exists with matching sha256 and byte size
#   - an unencrypted database.dump is readable by pg_restore --list
# Encrypted artifacts are hash-checked only; decryption happens during
# the restore drill with the operator-held private key.
#
# Usage: verify-backup.sh <backup-directory>
set -eu

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

DIR="${1:-}"
[ -n "$DIR" ] || die "usage: verify-backup.sh <backup-directory>"
[ -d "$DIR" ] || die "not a directory: $DIR"
[ -f "$DIR/manifest.txt" ] || die "manifest.txt missing; backup is incomplete: $DIR"

FAIL=0
COUNT=0
while IFS= read -r line; do
  case "$line" in
    file=*)
      COUNT=$((COUNT + 1))
      name="$(printf '%s' "$line" | sed -n 's/^file=\([^ ]*\).*/\1/p')"
      want_hash="$(printf '%s' "$line" | sed -n 's/.*sha256=\([0-9a-f]*\).*/\1/p')"
      want_bytes="$(printf '%s' "$line" | sed -n 's/.*bytes=\([0-9]*\).*/\1/p')"
      case "$name" in */*|..*) log "FAIL unsafe file name in manifest: $name"; FAIL=1; continue ;; esac
      if [ ! -f "$DIR/$name" ]; then
        log "FAIL missing $name"; FAIL=1; continue
      fi
      got_hash="$(sha256sum "$DIR/$name" | cut -d' ' -f1)"
      got_bytes="$(wc -c < "$DIR/$name" | tr -d ' ')"
      if [ "$got_hash" != "$want_hash" ]; then
        log "FAIL sha256 mismatch $name"; FAIL=1
      elif [ "$got_bytes" != "$want_bytes" ]; then
        log "FAIL size mismatch $name"; FAIL=1
      else
        log "OK $name bytes=$got_bytes"
      fi
      ;;
  esac
done < "$DIR/manifest.txt"

[ "$COUNT" -gt 0 ] || die "manifest lists no files: $DIR"

if [ -f "$DIR/database.dump" ]; then
  command -v pg_restore >/dev/null 2>&1 || die "pg_restore is not installed"
  if pg_restore --list "$DIR/database.dump" >/dev/null 2>&1; then
    log "OK database.dump readable by pg_restore"
  else
    log "FAIL database.dump not readable by pg_restore"; FAIL=1
  fi
fi

[ "$FAIL" -eq 0 ] || die "backup verification FAILED: $DIR"
log "backup verification PASSED files=$COUNT dir=$DIR"
