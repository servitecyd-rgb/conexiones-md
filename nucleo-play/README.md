# Núcleo Play (app Android)

App para administrar clientes de servicios de streaming: ventas en USDT con su
equivalente en bolívares (tasa Binance P2P o manual), avisos de vencimiento,
mensajes de WhatsApp, renovaciones, caja y retiros. Datos en Supabase
(proyecto `nucleo-play`), hora de Venezuela.

Hecha con HTML/JS (Vite) dentro de Capacitor. Letra Atkinson Hyperlegible,
colores negro `#080606`, vino tinto `#8a1c32` y dorado `#e8b960`.

## Carpetas

- `src/main.js` — pantallas y acciones.
- `src/datos.js` — todo lo que lee y guarda en Supabase.
- `src/tasa.js` — tasa USDT/Bs desde Binance P2P (promedio de los 5 mejores anuncios).
- `src/notificaciones.js` — avisos 2 días antes del cobro, 9:00 a. m. (hora de Caracas).
- `src/util.js` — fechas, teléfonos y textos de WhatsApp.
- `android/` — proyecto Android generado por Capacitor.
- `pruebas/` — pruebas de lógica y de punta a punta.

## Compilar el APK

Necesita Node 24, Java 21 y el Android SDK (plataforma 37).

```bash
npm install
npx vite build
npx cap sync android
cd android && ./gradlew assembleRelease
```

El APK queda en `android/app/build/outputs/apk/release/app-release.apk`.

**Firma:** el APK se firma con la llave `nucleo-play.jks` usando un archivo
`android/keystore.properties` (no se sube a GitHub). Para actualizar la app sin
desinstalarla hay que firmar siempre con **la misma llave** y subir `versionCode`
en `android/app/build.gradle`.

## Pruebas

```bash
node pruebas/logica.test.mjs
npx vite preview --port 4173 &
CORREO=... CLAVE=... node pruebas/e2e.cjs   # usa un usuario de PRUEBA
CORREO=... CLAVE=... node pruebas/limpiar.cjs
```
