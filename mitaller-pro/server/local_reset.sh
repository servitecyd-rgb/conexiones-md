#!/bin/sh
# Base local desechable, idéntica a la de la nube, para probar. Código del taller: PRUEBA-1234
set -e
cd /tmp
su postgres -c "dropdb --if-exists taller && createdb taller"
su postgres -c "psql -q -d taller -c \"do \\\$\\\$ begin create role anon nologin; exception when duplicate_object then null; end \\\$\\\$; alter user postgres password 'local';\""
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d taller" < "$(dirname "$0")/schema.sql"
su postgres -c "psql -q -d taller -c \"insert into app.team(code_hash) values (extensions.crypt('PRUEBA1234', extensions.gen_salt('bf')))\""
