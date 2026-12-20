#!/bin/sh
# Base local desechable, idéntica a la de la nube, para probar. Los talleres se crean desde la app (tm_create_team).
set -e
HERE="$(dirname "$(readlink -f "$0")")"
cd /tmp
pg_isready -q 2>/dev/null || service postgresql start >/dev/null 2>&1 || true
su postgres -c "dropdb --if-exists taller && createdb taller"
su postgres -c "psql -q -d taller -c \"do \\\$\\\$ begin create role anon nologin; exception when duplicate_object then null; end \\\$\\\$; do \\\$\\\$ begin create role authenticated nologin; exception when duplicate_object then null; end \\\$\\\$; alter user postgres password 'local';\""
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d taller" < "$HERE/schema.sql"
