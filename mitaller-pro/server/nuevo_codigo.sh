#!/bin/sh
# Crea un código de activación en la base LOCAL de prueba. Uso: ./server/nuevo_codigo.sh "Taller de Juan"
# En la nube (Supabase) se hace en el editor SQL:  select app.new_activation_code('Taller de Juan');
set -e
NOTA=$(printf '%s' "${1:-}" | sed "s/'/''/g")
cd /tmp && su postgres -c "psql -tA -d taller -c \"select app.new_activation_code('$NOTA')\""
