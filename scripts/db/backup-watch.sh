#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."

alert() {
  printf '%s\n' "$1" >&2
  logger -p user.err -t syntopica-backup -- "$1"
  exit 1
}

case ${1:-} in
  run)
    mkdir -p logs || alert 'Cannot create backup log directory'
    bash scripts/db/backup-key-tables.sh >>logs/db-backup.log 2>&1 ||
      alert 'Backup failed; check logs/db-backup.log and filesystem permissions'
    ;;
  check)
    now=$(date +%s)
    for dump in "${BACKUP_DIR:-backups}"/pg-key-*.dump; do
      [[ -s $dump && -s $dump.counts.tsv ]] || continue
      # Use the archive timestamp, not mtime: touching a stale dump cannot revive it.
      [[ ${dump##*/} =~ ^pg-key-([0-9]{8})-([0-9]{2})([0-9]{2})([0-9]{2})\.dump$ ]] || continue
      stamp=$(date -d "${BASH_REMATCH[1]} ${BASH_REMATCH[2]}:${BASH_REMATCH[3]}:${BASH_REMATCH[4]}" +%s) || continue
      if (( stamp <= now && now - stamp <= 30 * 3600 )); then exit 0; fi
    done
    alert 'No nonempty backup and counts pair within 30 hours'
    ;;
  *) echo 'Usage: backup-watch.sh run|check' >&2; exit 2 ;;
esac
