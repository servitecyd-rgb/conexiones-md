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
- **Identidad propia:** paquete `com.conexionesmd.mitaller`, origen `mitaller.conexionesmd.app` (no cambiarlo nunca: los datos del teléfono quedan ligados a él), nombre "Mi Taller", ícono provisional, llave de firma propia (`android/llave/LEEME.txt`, huella SHA-256 `56:FF:8D:7A:…:0B:37:98`). APK versión 2.8 (versionCode 11).
- Usuarios y porcentajes: administrador ve todo (incluido resumen por técnico). Al crear: "Administrador" y "Trabajador 1, 2…" (botón para agregar más; cada uno con su % de la ganancia). Después, Ajustes > Agregar trabajador o usuario. Cada trabajador guarda `weights = [p, (100-p)/2, (100-p)/2]` (así lo entienden también versiones viejas); su % es `techPct(u)`.
- **Apartados del dinero** (Ajustes > Reparto del dinero, o Dinero > Cambiar apartados): el administrador pone nombre y % a cada apartado (deben sumar 100) y el nombre del pago al trabajador (`cfg.funds`, `cfg.payName`, se sincronizan). Lo que no gana el trabajador se reparte en los apartados. `capital` siempre existe (se puede renombrar o poner en 0%): recibe pérdidas y centavos sueltos. Quitar un apartado lo apaga (`off`) para no perder su historia; sigue visible mientras tenga dinero. Al entregar se congela el reparto en la orden/venta (`weights` + `shares`), así cambiar apartados no cambia lo ya entregado; lo entregado antes de 2.7 (sin `shares`) sigue con gastos/capital. Ojo: `parts` de una orden son los repuestos, no confundir.
- **Varios talleres en una base, totalmente aislados** (`server/schema.sql`): cada taller es una fila de `app.teams`; usuarios, sesiones, registros e historial llevan `team_id` y cada función `tm_*` filtra por el taller de quien llama (dos talleres pueden usar los mismos ids sin chocar; probado en `tests/aislamiento.py`).
  - El administrador sube su taller desde Ajustes > Conectar con la nube > **Subir mi taller a la nube** (`tm_create_team`): el servidor crea el taller y **genera el código** (`XXXX-XXXX-XXXX`, ~60 bits, en la base solo queda su sha256). Los otros teléfonos se unen con ese código; cada usuario entra con su PIN.
  - **Código perdido o filtrado:** el admin lo ve siempre en Ajustes y puede **cambiarlo** (`tm_new_code`; los teléfonos conectados siguen). Si se perdieron todos los teléfonos: el dueño confirma por WhatsApp que es el número registrado del taller y corre `select app.reset_team_code('NUMERO_DEL_TALLER');` (devuelve el código nuevo).
  - Sincronización con fusión de tres vías, como antes.
- **Prueba gratis de 15 días + licencia mensual/anual** (`app/js/licencia.js`, tablas `app.licenses` y `app.activation_codes`):
  - Crear el taller **exige internet una vez**: se registra en el servidor con su número de taller (`lic.shop`) y su **WhatsApp**. Un mismo WhatsApp no abre otra prueba (el taller se crea, pero ya vencido, listo para activar).
  - Precios: **10 US$ mensual (30 días), 70 US$ anual (365 días)**, en `PLANS` de `licencia.js`; cada plan abre WhatsApp de la marca con el número del taller.
  - Cada código suma sus días desde el final de lo que ya tenía (prueba o pago): renovar antes no hace perder días. Un código = un taller, una vez. **5 intentos fallidos seguidos bloquean** los códigos de ese taller hasta que el dueño lo desbloquee.
  - **Regalos y de por vida** (los da el dueño desde el panel): regalar 15 días, 1 mes, 6 meses o 1 año (se suman como un código); **de por vida** se da y se quita (al quitarlo vuelve a lo que tenía pagado/regalado, o queda vencido; los datos no se tocan). Códigos de 15/30/180/365 días marcados **venta** o **regalo**, para saber quién pagó. Todo queda en `app.license_log`.
  - **Cuenta del taller** (`app.accounts`, `tm_register` con `p_email`/`p_pass`, `tm_sign_in`, `tm_change_pass`): al crear el taller se pide **correo y contraseña** (sin código de verificación, decisión del dueño). Un correo = un taller. En la bienvenida, **"Ya tengo cuenta: entrar"**: si el taller está en la nube, el servidor genera un código nuevo del taller, el teléfono se une y la persona entra con su PIN (los demás teléfonos siguen); si no está en la nube, recupera el mismo taller y licencia pero empieza sin órdenes. 5 contraseñas malas bloquean 15 min. Se cambia en Ajustes > Cuenta; si la olvidó, el dueño le da una temporal desde el panel.
  - Avisos: prueba en Inicio (en todo lado los últimos 3 días); lo pagado, los últimos 5 días; vencida, siempre. Al vencer se puede ver, compartir recibos/WhatsApp, exportar y respaldar; no crear ni editar.
  - Con internet manda la hora del servidor (el teléfono nunca manda la suya); sin internet el teléfono usa la hora más alta que ha visto. En la nube, vencida, `tm_sync` no guarda cambios pero no los descarta: quedan "Sin activar, N por subir" y suben al activar.
- **Pago dentro de la app** (`licencia.js` `buySheet`, tablas `app.pay_methods` y `app.payments`): el dueño pone sus datos de pago en el panel (Pagos > Tus datos de pago). En la app, Licencia > tocar un plan muestra esos datos (con Copiar), el taller elige método, pone referencia y **sube la foto del comprobante** (se achica a JPEG ≤1400 px, ≤1.1 MB; el servidor acepta ≤1.2 MB). Queda "Comprobante en revisión" (un pendiente por taller, 5 por día). El panel avisa (insignia, título y notificación del navegador solo mientras está abierto; revisa cada 60 s). Aprobar suma los días del plan como un código ('pago' en `license_log`); rechazar exige motivo y el taller lo ve. **Si pasa 1 hora sin revisar**, aparece el botón de WhatsApp con taller, plan y referencia. La app revisa cada 5 min y al abrir. Si no hay datos de pago cargados, el plan abre WhatsApp como antes. Ojo: `paySheet` en `equipos.js` es el abono de órdenes; el de la licencia se llama `buySheet`: no repetir nombres globales.
- **Eliminar cuenta y datos:** en la app, Ajustes > Eliminar cuenta (solo administrador): pide la contraseña de la cuenta y escribir ELIMINAR (`tm_delete_account`); borra en el servidor el taller, usuarios, registros, pagos y cuenta, y luego borra el teléfono. Talleres sin cuenta: botón de WhatsApp al dueño. En el panel: taller > "Eliminar este taller y sus datos" (escribir ELIMINAR, `tm_admin_delete`). Del WhatsApp borrado solo queda su huella sha256 en `app.used_phones`, para que no saque otra prueba gratis. No se puede deshacer.
- Reglas de dinero (base de caja): primero se repone la inversión; de la ganancia el trabajador cobra su %; el resto va a los apartados del taller (por defecto mitad Gastos varios / mitad Capital del negocio). Trabajos sin trabajador asignado: 1/3 al pago, resto a apartados (como antes). Ventas sin trabajador: todo a apartados.

## Lo que NO está hecho / límites conocidos
- Nunca se ha probado en un celular Android real, solo en Chromium simulado.
- Licencia: el WhatsApp no se verifica (no hay código por SMS); alguien podría usar un número inventado para otra prueba, o el número de otro para gastarle la suya. `tm_register` admite máximo 300 talleres nuevos por hora en total (freno contra registros masivos). Los 15 días están en `Calc.TRIAL_DAYS` y en `schema.sql`.
- **Proyecto Supabase del producto:** `mi-taller` (`gdbpenudhqzubfhilicl`), en una cuenta/organización aparte de la del taller propio. `server/schema.sql` ya está aplicado. `get_advisors` de seguridad deja dos avisos esperados: las funciones `tm_*` se pueden llamar sin iniciar sesión (así funciona la app: cada función revisa el código, el token o el taller) y las tablas tienen RLS sin políticas (a propósito: nadie lee las tablas directo).
- El sitio web `mitaller.conexionesmd.app` (la PWA) aún no está publicado: falta crear el sitio en Netlify y el registro DNS del subdominio. El APK no lo necesita (sirve la app desde dentro).
- El ícono es provisional (llave inglesa naranja, `tools/iconos.py`); cambiarlo cuando haya diseño de marca.
- El texto de versión dice "2.8" y el caché del service worker se llama `taller-v11`; subir ambos con cada versión.
- `app/js/config.js` tiene la URL y la clave **publishable** (pública a propósito). La clave secreta y la contraseña de la base nunca van al código ni al chat.

## Panel del dueño (`admin/index.html`)
- Página aparte, **no va en el APK**. Entra con **contraseña** (botón "Contraseña" arriba, se crea después de entrar una vez) o con el **enlace que llega al correo** (Supabase Auth; vuelve al panel con la sesión después del `#`). La sesión queda guardada en ese navegador. Si Supabase dice "muchos intentos" (límite de correos por hora), esperar ~1 hora y pedir el enlace una sola vez. Si algún día se configura SMTP propio y las plantillas traen `{{ .Token }}`, también acepta el código de 6 números. Solo funciona si ese usuario está en `app.owners` (por su id, no por correo). La dirección del panel debe estar en Supabase > Authentication > URL Configuration (Site URL o Redirect URLs). Sin SMTP propio no se pueden editar las plantillas de correo. El correo integrado de Supabase solo manda a miembros de la organización y pocas veces por hora: sirve para el dueño, no para clientes. Funciones `tm_admin_*` (solo `authenticated`, cada una revisa `app.is_owner()`).
- Muestra todos los talleres con su estado (pagando, en prueba, regalo, de por vida, vencido), WhatsApp, si usa la nube e historial; regala tiempo, da/quita de por vida, desbloquea códigos y saca códigos de venta o regalo (se ven una sola vez, con botón de WhatsApp).
- Dar acceso a un dueño: que entre una vez al panel con el enlace del correo (queda creado en Auth, el panel le dirá "no es dueño") y luego `insert into app.owners (user_id, note) select id, 'dueño' from auth.users where email = 'CORREO';`.
- Pestaña **Pagos**: comprobantes por revisar (aprobar / rechazar con motivo), los últimos revisados y "Tus datos de pago" (agregar, editar, ocultar, borrar). Botón "Avisarme cuando llegue un pago".
- Muestra el correo de cada taller y da **contraseñas temporales** (`tm_admin_reset_pass`, se ven una vez, con botón de WhatsApp).
- **Publicado en https://mitaller-panel.netlify.app** (proyecto Netlify `mitaller-panel`, id `0e4e4f0e-0ec7-4655-9811-21c1181ee155`; se sube la carpeta `admin/` con su `netlify.toml`). Netlify tiene activado "Netlify team login" para visitantes: hay que haber entrado a Netlify en el mismo navegador. Esa dirección debe ser el Site URL de Supabase Auth.

## Arquitectura rápida
- `app/js/calc.js` cálculos puros (dinero, reparto, teléfonos, merge3) · `db.js` IndexedDB · `core.js` estado, utilidades, íconos · `plantillas.js` monedas/plantillas/estados/marca · `equipos.js` recepción y órdenes · `gestion.js` clientes, inventario, dinero · `sync.js` nube · `app.js` rutas, pantallas, ajustes, bienvenida.
- `server/schema.sql` base privada; todo acceso por funciones `SECURITY DEFINER` `tm_*`, nunca tablas directas. `server/local_reset.sh` crea una base local desechable (Postgres, la enciende si está apagada); los talleres se crean como en la app (`mockapi.new_team`).
- `android/` WebView + `build.sh` (javac/d8/aapt/zipalign/apksigner, sin Gradle; busca el SDK en `ANDROID_HOME`, `/opt/android-sdk`, `~/Android/Sdk`…; necesita `build-tools;35.0.0` y `platforms;android-34`). Sale `android/out/mitaller.apk`. Considera pasar a Gradle o Capacitor si en el computador del dueño es más fácil compilar así. Con cada versión subir `versionCode`/`versionName` en `AndroidManifest.xml`.

## Cómo probar (corre todo antes de entregar algo)
- `node --test tests/calc.test.js` (20 pruebas)
- `python3 tests/pro.py` (bienvenida + 7 tipos de taller/monedas) · `python3 tests/e2e.py` · `python3 tests/resumen.py` · `python3 tests/apartados.py` (Trabajador 1, 2…, apartados con nombre y %, lo entregado no cambia; capturas en `/tmp/apartados`)
- `./server/local_reset.sh` antes de cada una: `python3 tests/sync_e2e.py` (3 teléfonos simulados) · `python3 tests/server_rules.py` (permisos) · `python3 tests/aislamiento.py` (un taller no ve ni toca otro; cambiar y reponer código) · `python3 tests/licencia_rules.py` (registro por WhatsApp, códigos de 30/365 días, repetido, ajeno, 5 intentos, escritura vencida, reloj) · `python3 tests/prueba.py` (prueba gratis y de por vida en el teléfono, capturas en `/tmp/prueba`) · `python3 tests/panel_rules.py` (regalos, de por vida, códigos venta/regalo, permisos del panel) · `python3 tests/panel.py` (panel en el navegador, capturas en `/tmp/panel`) · `python3 tests/cuentas_rules.py` (cuenta del taller en el servidor) · `python3 tests/cuenta.py` (crear con cuenta, entrar desde otro teléfono con y sin nube, cambiar contraseña; capturas en `/tmp/cuenta`) · `python3 tests/pagos_rules.py` (pagos y borrar en el servidor) · `python3 tests/pagos.py` (pagar con comprobante, WhatsApp a la hora, aprobado/rechazado, eliminar cuenta; capturas en `/tmp/pagos`) · `python3 tests/panel_pagos.py` (pestaña Pagos del panel; capturas en `/tmp/panel`)
- Las pruebas sin base local usan `tests/fakeserver.py` (responde "prueba de 15 días" al crear el taller).
- Necesitan Playwright con Chromium y, para sync, Postgres local. Las pruebas sirven la app como `https://mitaller.conexionesmd.app/...` por intercepción; si cambias el origen del producto, actualiza las rutas en los tests.

## Códigos de activación (los genera el dueño)
- Lo normal es sacarlos en el **panel** (pestaña Códigos). Por SQL: `select app.new_activation_code(30, 'Taller de Juan, mes de enero', 'venta');` (15, 30, 180 o 365 días; 'venta' o 'regalo'). Devuelve algo como `MT-7KQ2-H9XD-4RTB` y se ve **una sola vez** (en la base queda cifrado): cópialo y mándalo al cliente.
- Ver los vendidos: `select days, note, created_at, used_at, used_by from app.activation_codes order by created_at desc;` (`used_by` es el "Número del taller" que sale en Ajustes > Licencia y en el mensaje de WhatsApp del cliente).
- Ver talleres: `select shop_id, name, phone, trial, paid_until, code_fails from app.licenses order by created_at desc;`
- Reponer el código de un taller que lo perdió (tras confirmar su WhatsApp): `select app.reset_team_code('NUMERO_DEL_TALLER');`
- Desbloquear un taller tras 5 intentos fallidos: `select app.unblock_codes('NUMERO_DEL_TALLER');`
- En la base local de prueba: `./server/nuevo_codigo.sh 30 "nota" venta`.
- Nunca pegar códigos sin usar en el código ni en el chat.

## Plan de mejoras (en este orden; marca cada una al terminar)
**Fase 1 — lo necesario para poder entregarla a clientes**
1.1 ✅ **Prueba gratis de 15 días + activación:** el trial arranca al crear el taller; al día 15 se bloquea crear/editar pero se puede ver y exportar; código de activación (lo genera el dueño, un uso por taller); aviso con días restantes. Validar el vencimiento en el servidor (no solo en el teléfono) para que no se burle cambiando la fecha.
1.2 ✅ **Identidad propia del APK:** nuevo paquete (p. ej. `com.conexionesmd.mitaller`), nuevo origen/dominio, **llave de firma nueva** (ver `android/llave/LEEME.txt`; guardarla en dos sitios, sin subirla a git), nombre e ícono del producto, actualizar `AndroidManifest.xml`, `MainActivity.java`, `Files.java`, `build.sh` y los tests.
1.3 ✅ **Un taller por cliente, creado por él mismo:** proyecto Supabase del producto; función para crear taller (genera su código), aislamiento total entre talleres (probar que un taller no puede leer otro), plan para cuando alguien pierda el código. Revisar `get_advisors` de seguridad.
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
3.3 ✅ Panel del dueño del producto: talleres activos, vencimientos, activaciones, regalos y de por vida (`admin/index.html`).
3.4 Página de venta + flyers (los flyers los hace el dueño en el chat de Claude).

## Reglas
- No mostrar datos reales de ningún taller en capturas públicas.
- Cada cambio visible: captura antes de decir "listo". Cada cambio de cálculo: prueba en `calc.test.js`.
- No marcar la app como terminada sin la prueba en celular real (1.4).
- Si una tarea es larga, avanza por partes y avisa; el dueño volverá al chat de Claude para que revise y sugiera mejoras, así que deja al final un resumen corto de qué cambió y qué queda.
