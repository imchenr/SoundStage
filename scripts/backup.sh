#!/bin/sh
set -eu
: "${DATABASE_URL:?Set DATABASE_URL}"
umask 077
mkdir -p "${BACKUP_DIR:-backups}"
target="${BACKUP_DIR:-backups}/competition-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
pg_dump --dbname="$DATABASE_URL" -Fc --no-owner --no-acl --schema=judge --schema=vote --file="$target.partial"
pg_restore --list "$target.partial" >/dev/null
mv "$target.partial" "$target"
printf '%s\n' "$target"
