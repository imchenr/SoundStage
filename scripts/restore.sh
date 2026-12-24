#!/bin/sh
set -eu
: "${RESTORE_DATABASE_URL:?Use a new, empty database}"
: "${1:?Pass a pg_dump archive}"
pg_restore --single-transaction --exit-on-error --no-owner --no-acl --dbname="$RESTORE_DATABASE_URL" "$1"
psql -X --set ON_ERROR_STOP=1 "$RESTORE_DATABASE_URL" <<'SQL'
BEGIN;
DELETE FROM judge.sessions;
UPDATE vote.gate SET deadline=0;
UPDATE judge.live SET body=jsonb_set(jsonb_set(body,ARRAY[mode,'ends'],'0'),ARRAY[mode,'scoring'],'false'),rev=rev+1;
INSERT INTO judge.history(mode,action) SELECT mode,'restore' FROM judge.live;
COMMIT;
SELECT mode,rev FROM judge.live;
SQL
