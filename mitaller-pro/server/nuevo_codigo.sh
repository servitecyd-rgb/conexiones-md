#!/bin/sh
# Crea un código de activación en la base LOCAL de prueba. Uso: ./server/nuevo_codigo.sh 30 "Taller de Juan" [venta|regalo]   (15, 30, 180 o 365 días)
# En la nube (Supabase) se hace en el editor SQL:  select app.new_activation_code(30, 'Taller de Juan');
set -e
DIAS=${1:-30}; case "$DIAS" in 15|30|180|365) ;; *) echo "Los días son 15, 30, 180 o 365"; exit 1;; esac
TIPO=${3:-venta}; case "$TIPO" in venta|regalo) ;; *) echo "El tipo es venta o regalo"; exit 1;; esac
NOTA=$(printf '%s' "${2:-}" | sed "s/'/''/g")
cd /tmp && su postgres -c "psql -tA -d taller -c \"select app.new_activation_code($DIAS, '$NOTA', '$TIPO')\""
