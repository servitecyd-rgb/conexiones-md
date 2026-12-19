# Mi Taller (producto de Conexiones-md) — guía para Claude Code

Léeme completo antes de tocar nada. El dueño habla **español** (venezolano, vive en Bogotá): responde en español, corto y claro, y muéstrale capturas de pantalla cuando haya cambios visibles. Pide su OK solo para decisiones de dinero, precios o cosas que no se pueden deshacer.

## Qué es
App móvil (PWA + APK Android con WebView) para administrar un taller de servicio técnico: recibir equipos, órdenes, abonos, repuestos, ganancia y reparto del dinero. Nació como la app del taller propio "Conexiones MD" (Venezuela, celulares, USD + bolívares). Esta carpeta es la **copia para vender a otros talleres** (Colombia primero). Se promociona con un flyer que dice **"15 días de prueba gratis"**, WhatsApp de la marca +57 324 274 0776.

**La app del taller propio vive en otro lado y NO se toca**: ni su base de datos Supabase, ni su llave de firma, ni su origen `taller.conexionesmd.app`. Aquí no hay datos reales de nadie, ni llaves, ni códigos de equipo. Nunca pegues claves en el código ni en el chat.

## Estado actual (ya hecho y probado en simulación)
- Offline-first: JS puro, IndexedDB. Dinero guardado como **enteros en centavos** de la moneda principal (en pesos, dec 0).
- **Plantillas de taller** (`app/js/plantillas.js`): celulares, computadores, motos, carros (estado extra "Esperando aprobación"), electrodomésticos/aires, bicicletas y otro. Cada una define campos de recepción, fallas rápidas, accesorios, servicios, categorías, textos del recibo, garantía, ícono y género gramatical del sustantivo.
- **Pantalla de bienvenida** (tipo de taller → nombre, WhatsApp, dirección, moneda, color) y ajustes para cambiar tipo/color/logo (moneda se bloquea cuando ya hay datos).
- **Monedas:** `usd_bs` (USD + bolívares con tasa BCV), `usd` (solo dólares), `cop`, `mxn`, `pen`; métodos de pago y formato por país; WhatsApp por país.
- Recibo con logo y color del taller; 6 colores de marca.
- **Identidad propia:** paquete `com.conexionesmd.mitaller`, origen `mitaller.conexionesmd.app` (no cambiarlo nunca: los datos del teléfono quedan ligados a él), nombre "Mi Taller", ícono provisional, llave de firma propia (`android/llave/LEEME.txt`, huella SHA-256 `56:FF:8D:7A:…:0B:37:98`). APK versión 2.2 (versionCode 5).
- Usuarios y porcentajes: administrador ve todo (incluido resumen por técnico); cada técnico tiene reparto [técnico, gastos, capital] configurable.
- Sincronización entre teléfonos vía Supabase con funciones `tm_*` (código del taller + PIN), fusión de tres vías. Esquema en `server/schema.sql`.
- **Prueba gratis de 15 días + activación** (`app/js/licencia.js`, tablas `app.licenses` y `app.activation_codes`): arranca al crear el taller (al terminar la bienvenida) y se registra en el servidor con un número de taller (`lic.shop`). Aviso en Inicio con los días que quedan (y en todas las pantallas los últimos 3 días). Al vencer: se puede ver, compartir recibos/WhatsApp, exportar a Excel y guardar respaldo; no se puede crear ni editar (las acciones abren "Activar la app"). Con internet manda la fecha del servidor (`tm_license` / `tm_sync`); sin internet el teléfono usa la hora más alta que ha visto, así atrasar el reloj no sirve. En la nube, con la prueba vencida `tm_sync` no guarda cambios pero tampoco los descarta: quedan "Sin activar, N por subir" y suben al activar. Activación con `tm_activate` (un código = un taller).
- Reglas de dinero (base de caja): el técnico cobra su % de la ganancia; el resto se reparte mitad gastos varios / mitad capital del negocio (el fondo de reposición de inversión se descuenta primero). Mantener esto salvo que el dueño diga otra cosa.

## Lo que NO está hecho / límites conocidos
- Nunca se ha probado en un celular Android real, solo en Chromium simulado.
- Prueba gratis: un teléfono que nunca tiene internet solo se controla en el propio teléfono (borrar los datos de la app reinicia la prueba, pero también borra todo lo anotado). Cualquiera puede registrar números de taller con `tm_license` (no hay límite de intentos): revisar en 1.3. Los 15 días están en dos sitios: `Calc.TRIAL_DAYS` y `interval '15 days'` en `schema.sql`.
- Cada instalación aún apunta a una sola base compartida (no hay "crear mi taller" por cliente).
- El sitio web `mitaller.conexionesmd.app` (la PWA) aún no está publicado: falta crear el sitio en Netlify y el registro DNS del subdominio. El APK no lo necesita (sirve la app desde dentro).
- El ícono es provisional (llave inglesa naranja, `tools/iconos.py`); cambiarlo cuando haya diseño de marca.
- El texto de versión dice "2.2" y el caché del service worker se llama `taller-v5`; subir ambos con cada versión.
- `app/js/config.js` tiene valores de relleno: hay que poner el proyecto Supabase del producto (tarea 1.3).

## Arquitectura rápida
- `app/js/calc.js` cálculos puros (dinero, reparto, teléfonos, merge3) · `db.js` IndexedDB · `core.js` estado, utilidades, íconos · `plantillas.js` monedas/plantillas/estados/marca · `equipos.js` recepción y órdenes · `gestion.js` clientes, inventario, dinero · `sync.js` nube · `app.js` rutas, pantallas, ajustes, bienvenida.
- `server/schema.sql` base privada; todo acceso por funciones `SECURITY DEFINER` `tm_*`, nunca tablas directas. `server/local_reset.sh` crea una base local desechable (Postgres) con código `PRUEBA-1234`.
- `android/` WebView + `build.sh` (javac/d8/aapt/zipalign/apksigner, sin Gradle; busca el SDK en `ANDROID_HOME`, `/opt/android-sdk`, `~/Android/Sdk`…; necesita `build-tools;35.0.0` y `platforms;android-34`). Sale `android/out/mitaller.apk`. Considera pasar a Gradle o Capacitor si en el computador del dueño es más fácil compilar así. Con cada versión subir `versionCode`/`versionName` en `AndroidManifest.xml`.

## Cómo probar (corre todo antes de entregar algo)
- `node --test tests/calc.test.js` (14 pruebas)
- `python3 tests/pro.py` (bienvenida + 7 tipos de taller/monedas) · `python3 tests/e2e.py` · `python3 tests/resumen.py`
- `./server/local_reset.sh` antes de cada una: `python3 tests/sync_e2e.py` (3 teléfonos simulados) · `python3 tests/server_rules.py` (permisos) · `python3 tests/licencia_rules.py` (prueba y códigos en el servidor) · `python3 tests/prueba.py` (prueba gratis en el teléfono, capturas en `/tmp/prueba`)
- Necesitan Playwright con Chromium y, para sync, Postgres local. Las pruebas sirven la app como `https://mitaller.conexionesmd.app/...` por intercepción; si cambias el origen del producto, actualiza las rutas en los tests.

## Códigos de activación (los genera el dueño)
- En Supabase, editor SQL: `select app.new_activation_code('Taller de Juan, Bogotá');` devuelve algo como `MT-7KQ2-H9XD-4RTB`. Se ve **una sola vez** (en la base queda cifrado): cópialo y mándalo al cliente.
- Ver los vendidos: `select note, created_at, used_at, used_by from app.activation_codes order by created_at desc;` (`used_by` es el "Número del taller" que el cliente ve en Ajustes > Licencia y manda por WhatsApp).
- En la base local de prueba: `./server/nuevo_codigo.sh "nota"`.
- Nunca pegar códigos sin usar en el código ni en el chat.

## Plan de mejoras (en este orden; marca cada una al terminar)
**Fase 1 — lo necesario para poder entregarla a clientes**
1.1 ✅ **Prueba gratis de 15 días + activación:** el trial arranca al crear el taller; al día 15 se bloquea crear/editar pero se puede ver y exportar; código de activación (lo genera el dueño, un uso por taller); aviso con días restantes. Validar el vencimiento en el servidor (no solo en el teléfono) para que no se burle cambiando la fecha.
1.2 ✅ **Identidad propia del APK:** nuevo paquete (p. ej. `com.conexionesmd.mitaller`), nuevo origen/dominio, **llave de firma nueva** (ver `android/llave/LEEME.txt`; guardarla en dos sitios, sin subirla a git), nombre e ícono del producto, actualizar `AndroidManifest.xml`, `MainActivity.java`, `Files.java`, `build.sh` y los tests.
1.3 **Un taller por cliente, creado por él mismo:** proyecto Supabase del producto; función para crear taller (genera su código), aislamiento total entre talleres (probar que un taller no puede leer otro), plan para cuando alguien pierda el código. Revisar `get_advisors` de seguridad.
1.4 Probar en un Android real (instalar, crear taller, trabajar sin internet, sincronizar dos teléfonos, compartir recibo por WhatsApp).
**Fase 2 — valor para el taller**
2.1 Cotizaciones (presupuesto antes de reparar, aprobación por WhatsApp, pasa a orden).
2.2 Catálogo de servicios con precios editable por taller.
2.3 Recordatorios de mantenimiento por fecha o kilometraje (motos/carros) con mensaje de WhatsApp.
2.4 Cierre de caja diario con cuadre de efectivo.
2.5 Respaldo/exportación a Excel y restauración; respaldo automático periódico.
**Fase 3 — crecer**
3.1 Más tipos de taller (relojería, ebanistería, sastrería, mascotas…) y nombre editable en "otro".
3.2 Métodos de pago por país editables.
3.3 Panel del dueño del producto: talleres activos, vencimientos, activaciones.
3.4 Página de venta + flyers (los flyers los hace el dueño en el chat de Claude).

## Reglas
- No mostrar datos reales de ningún taller en capturas públicas.
- Cada cambio visible: captura antes de decir "listo". Cada cambio de cálculo: prueba en `calc.test.js`.
- No marcar la app como terminada sin la prueba en celular real (1.4).
- Si una tarea es larga, avanza por partes y avisa; el dueño volverá al chat de Claude para que revise y sugiera mejoras, así que deja al final un resumen corto de qué cambió y qué queda.
