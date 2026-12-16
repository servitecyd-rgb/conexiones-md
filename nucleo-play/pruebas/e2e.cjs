// Prueba de punta a punta: usa la app como una persona, contra Supabase real.
// Uso: CORREO=... CLAVE=... node pruebas/e2e.cjs  (con "npm run preview" encendido)
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const URL_APP = process.env.URL_APP || 'http://localhost:4173/';
const CORREO = process.env.CORREO;
const CLAVE = process.env.CLAVE;
const CAPTURAS = process.env.CAPTURAS || '/tmp/capturas';
fs.mkdirSync(CAPTURAS, { recursive: true });

const sb = createClient('https://rgwvudwyrelqrhhfxuxi.supabase.co', 'sb_publishable_8PFlzfeP-hkwdqoc-iwWeA_-mj3XADE',
  { auth: { persistSession: false } });

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' }).format(new Date());
const sumar = (f, d) => { const [a, m, dd] = f.split('-').map(Number); return new Date(Date.UTC(a, m - 1, dd + d)).toISOString().slice(0, 10); };

let pasos = 0;
const resultados = [];
async function paso(nombre, fn) {
  pasos++;
  try { await fn(); resultados.push(`✔ ${pasos}. ${nombre}`); console.log(`✔ ${pasos}. ${nombre}`); }
  catch (e) { resultados.push(`✘ ${pasos}. ${nombre}: ${e.message}`); console.log(`✘ ${pasos}. ${nombre}\n   ${e.stack}`); throw e; }
}

const respuestaBinance = (precios) => JSON.stringify({ code: '000000', data: precios.map((p) => ({ adv: { price: String(p) } })) });

(async () => {
  const navegador = await chromium.launch();
  const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'es-VE', timezoneId: 'America/Caracas' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL_APP });
  const page = await ctx.newPage();
  const erroresConsola = [];
  page.on('pageerror', (e) => erroresConsola.push(String(e)));

  // Binance: en el navegador de pruebas se simula la respuesta (en el celular se pide de verdad).
  let binanceFalla = false;
  await page.route('**/p2p.binance.com/**', (r) => (binanceFalla
    ? r.abort()
    : r.fulfill({ status: 200, contentType: 'application/json', body: respuestaBinance([1060, 1060, 1062, 1062, 1062, 1070]) })));
  // Registra los enlaces de WhatsApp en vez de abrirlos.
  await page.addInitScript(() => { window.__abiertos = []; window.open = (u) => { window.__abiertos.push(u); return null; }; });

  const captura = (n) => page.screenshot({ path: path.join(CAPTURAS, n + '.png'), fullPage: false });
  const aviso = () => page.locator('#aviso-vivo');
  const limpiarAviso = () => page.evaluate(() => { const a = document.getElementById('aviso-vivo'); a.textContent = ''; a.className = 'toast'; });
  const axe = async (pantalla) => {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    const graves = r.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
    if (graves.length) throw new Error(`Accesibilidad (${pantalla}): ` + graves.map((v) => `${v.id}: ${v.nodes.length} → ${v.nodes[0].html.slice(0, 120)}`).join(' | '));
  };
  const menu = (t) => page.locator('nav.menu button', { hasText: t }).click();
  const chip = (form, t) => page.locator(`${form} label.chip`, { hasText: new RegExp(`^${t}$`) }).click();

  await page.goto(URL_APP);

  // ---------- 1. Entrada ----------
  await paso('Entrada: contraseña incorrecta muestra un error claro', async () => {
    await page.getByLabel('Correo').fill(CORREO);
    await page.getByLabel('Contraseña', { exact: true }).fill('mala-clave');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByText('Correo o contraseña incorrectos.').first().waitFor();
    await axe('entrada');
    await captura('01-entrada');
  });
  await paso('Entrada: con correo y contraseña correctos entra al Inicio', async () => {
    await page.getByLabel('Contraseña', { exact: true }).fill(CLAVE);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByRole('button', { name: '+ Nuevo cliente' }).waitFor();
    await page.getByText('Para empezar, agrega tus').waitFor();
  });
  await sb.auth.signInWithPassword({ email: CORREO, password: CLAVE });
  const { data: { user } } = await sb.auth.getUser();

  await paso('Tasa de Binance P2P visible arriba (promedio de los 5 mejores: 1.061,2 Bs)', async () => {
    await page.getByRole('button', { name: /Tasa de hoy: 1 USDT igual a 1\.061,2 bolívares\. De Binance/ }).waitFor();
  });

  // ---------- 9. Ajustes ----------
  await paso('Ajustes: agregar servicios y métodos de pago', async () => {
    await menu('Ajustes');
    for (const s of ['Netflix', 'Disney', 'Spotify']) {
      await page.getByLabel('Nuevo servicio').fill(s);
      await page.getByRole('button', { name: 'Agregar servicio' }).click();
      await page.locator('#t-servicios').locator('..').locator('.opcion-nombre', { hasText: new RegExp(`^${s}$`) }).waitFor();
    }
    for (const m of ['Pago móvil', 'Binance', 'Zelle']) {
      await page.getByLabel('Nuevo método de pago').fill(m);
      await page.getByRole('button', { name: 'Agregar método de pago' }).click();
      await page.locator('#t-metodos_pago').locator('..').locator('.opcion-nombre', { hasText: new RegExp(`^${m}$`) }).waitFor();
    }
    await axe('ajustes');
  });
  await paso('Ajustes: editar el nombre de un servicio', async () => {
    await page.getByRole('button', { name: 'Editar Spotify' }).click();
    await page.getByLabel('Nuevo nombre para Spotify').fill('Spotify Premium');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.locator('.opcion-nombre', { hasText: 'Spotify Premium' }).waitFor();
  });
  await paso('Ajustes: quitar un método SIN ventas lo borra', async () => {
    await page.getByRole('button', { name: 'Quitar Zelle' }).click();
    await page.getByRole('button', { name: 'Sí, quitar' }).click();
    await assert.doesNotReject(aviso().getByText('"Zelle" se borró.').waitFor());
    const { data } = await sb.from('metodos_pago').select('nombre');
    assert.ok(!data.some((m) => m.nombre === 'Zelle'));
  });

  // ---------- 2 y 3. Nuevo cliente ----------
  const imagen = path.join(CAPTURAS, 'foto-prueba.png');
  await page.screenshot({ path: imagen, clip: { x: 0, y: 0, width: 300, height: 300 } });
  await paso('Nuevo cliente con imagen, servicio, plazo, método, pago y costo (Bs a tasa Binance)', async () => {
    await menu('Inicio');
    await page.getByRole('button', { name: '+ Nuevo cliente' }).click();
    await page.locator('input[type=file]').setInputFiles(imagen);
    await page.getByLabel('Nombre y apellido').fill('María Pérez');
    await page.getByLabel('Teléfono (WhatsApp)').fill('0414-123.45.67');
    await chip('form', 'Netflix'); await chip('form', '30 días'); await chip('form', 'Pago móvil');
    await page.getByLabel('Me pagó (USDT)').fill('3,5');
    await page.getByLabel('Me costó (USDT)').fill('2');
    const r = page.locator('#resumen-venta');
    await r.getByText('3.714,2 Bs').waitFor();               // 3,5 × 1.061,2
    await r.getByText('2 USDT').first().waitFor();          // capital
    await r.getByText('1,5 USDT').waitFor();                // ganancia
    await axe('nuevo cliente');
    await captura('02-nuevo-cliente');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.getByRole('heading', { name: 'Entregar datos' }).waitFor();
    const { data: s } = await sb.from('suscripciones').select('*, clientes(*)').single();
    assert.equal(Number(s.precio_usdt), 3.5); assert.equal(Number(s.costo_usdt), 2); assert.equal(Number(s.ganancia_usdt), 1.5);
    assert.equal(Number(s.tasa_bs), 1061.2, 'la venta guarda su tasa');
    assert.equal(s.plazo_dias, 30); assert.equal(s.fecha_inicio, hoy()); assert.equal(s.fecha_vence, sumar(hoy(), 30));
    assert.ok(s.clientes.imagen_path.startsWith(user.id + '/'), 'imagen en {user_id}/archivo');
    const { data: arch } = await sb.storage.from('imagenes').list(user.id);
    assert.equal(arch.length, 1); assert.ok(arch[0].metadata.size < 60000, 'imagen pequeña');
  });

  // ---------- 6. Entregar datos ----------
  await paso('Entregar datos: guarda correo/contraseña/perfil/PIN y arma el mensaje bonito', async () => {
    await page.getByLabel('Correo de la cuenta').fill('cuenta@correo.com');
    await page.getByLabel('Contraseña', { exact: true }).fill('Clave123');
    await page.getByLabel('Perfil o usuario').fill('María');
    await page.getByLabel('PIN').fill('1234');
    const m = page.locator('#mensaje-datos');
    await m.getByText(/Núcleo Play/).waitFor();
    const txt = await m.textContent();
    assert.match(txt, /¡Tu servicio de Netflix está listo!/);
    assert.match(txt, /Estos son los datos para iniciar sesión/);
    assert.match(txt, /Correo: cuenta@correo\.com/); assert.match(txt, /Contraseña: Clave123/);
    assert.match(txt, /Perfil: María/); assert.match(txt, /PIN: 1234/);
    await axe('entregar');
    await captura('03-entregar');
    await page.getByRole('button', { name: 'Guardar y copiar mensaje' }).click();
    await aviso().getByText('Mensaje copiado').waitFor();
    const copiado = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copiado, /PIN: 1234/);
    await page.getByRole('button', { name: 'Guardar y enviar por WhatsApp' }).click();
    await page.waitForFunction(() => window.__abiertos.length > 0);
    const url = await page.evaluate(() => window.__abiertos.pop());
    assert.ok(url.startsWith('https://wa.me/584141234567?text='), url);
    assert.match(decodeURIComponent(url), /Tu servicio de \*Netflix\* está listo/);
    const { data: s } = await sb.from('suscripciones').select('correo,contrasena,perfil,pin').single();
    assert.deepEqual(s, { correo: 'cuenta@correo.com', contrasena: 'Clave123', perfil: 'María', pin: '1234' });
  });

  // Segundo y tercer cliente
  async function nuevaVenta(nombre, tel, servicio, plazo, precio, costo) {
    await menu('Inicio');
    await page.getByRole('button', { name: '+ Nuevo cliente' }).click();
    await page.getByLabel('Nombre y apellido').fill(nombre);
    await page.getByLabel('Teléfono (WhatsApp)').fill(tel);
    await chip('form', servicio); await chip('form', `${plazo} días`); await chip('form', 'Binance');
    await page.getByLabel('Me pagó (USDT)').fill(precio);
    await page.getByLabel('Me costó (USDT)').fill(costo);
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.getByRole('heading', { name: 'Entregar datos' }).waitFor();
  }
  async function cambiarInicio(nombre, inicio) {
    await menu('Inicio');
    await page.getByRole('button', { name: new RegExp(`^${nombre}\\.`) }).click();
    await page.getByRole('button', { name: 'Corregir montos de esta venta' }).click();
    await page.getByLabel('Fecha de inicio (AAAA-MM-DD)').fill(inicio);
    await limpiarAviso();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await aviso().getByText('Venta corregida.').waitFor();
  }

  await paso('Validación: no deja guardar sin servicio ni montos', async () => {
    await menu('Inicio');
    await page.getByRole('button', { name: '+ Nuevo cliente' }).click();
    await page.getByLabel('Nombre y apellido').fill('Sin datos');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.locator('#error-form', { hasText: 'Elige el servicio.' }).waitFor();
  });

  await nuevaVenta('José Gómez', '04241112233', 'Disney', 60, '6', '4');
  await nuevaVenta('Ana Torres', '04125556677', 'Spotify Premium', 90, '10', '7');

  // ---------- Estados ----------
  await paso('Estado "por vencer": 2 días antes de la fecha de cobro aparece el aviso en Inicio', async () => {
    await cambiarInicio('José Gómez', sumar(hoy(), 2 - 60));
    await cambiarInicio('Ana Torres', sumar(hoy(), -95));
    await menu('Inicio');
    await page.getByText(/José Gómez pasó a "por vencer"\. Su Disney vence en 2 días/).waitFor();
    const n = (t) => page.locator('.contador', { hasText: t }).locator('.num').textContent();
    assert.equal(await n('Activos'), '1'); assert.equal(await n('Por vencer'), '1'); assert.equal(await n('Vencidos'), '1');
    const { data } = await sb.from('suscripciones_estado').select('estado, clientes(nombre)');
    const est = Object.fromEntries(data.map((x) => [x.clientes.nombre, x.estado]));
    assert.deepEqual(est, { 'María Pérez': 'activo', 'José Gómez': 'por_vencer', 'Ana Torres': 'vencido' });
    await axe('inicio');
    await captura('04-inicio');
  });
  await paso('Filtros y búsqueda en Inicio', async () => {
    await page.locator('.contador', { hasText: 'Vencidos' }).click();
    assert.equal(await page.locator('#lista-clientes li').count(), 1);
    await page.getByRole('button', { name: 'Ver todos' }).click();
    await page.getByLabel('Buscar cliente').fill('maría');
    assert.equal(await page.locator('#lista-clientes li').count(), 1);
    await page.getByLabel('Buscar cliente').fill('');
    assert.equal(await page.locator('#lista-clientes li').count(), 3);
  });

  // ---------- 5. Aviso por WhatsApp ----------
  await paso('Botón de aviso por WhatsApp con el mensaje pedido', async () => {
    await page.getByRole('button', { name: 'Avisar por WhatsApp' }).first().click();
    const txt = await page.locator('#mensaje-aviso').textContent();
    assert.match(txt, /Núcleo Play/); assert.match(txt, /Hola José/);
    assert.match(txt, /en 2 días .* se vence tu servicio de Disney/);
    assert.match(txt, /¿Deseas continuar\? Avísanos con anterioridad para renovarlo o darte los datos nuevos\./);
    await axe('aviso');
    await captura('05-aviso');
    await page.getByRole('button', { name: 'Enviar por WhatsApp' }).click();
    await page.waitForFunction(() => window.__abiertos.length > 0);
    const url = await page.evaluate(() => window.__abiertos.pop());
    assert.ok(url.startsWith('https://wa.me/584241112233?text='), url);
  });

  // ---------- 7. Renovar ----------
  let idAnterior;
  await paso('Renovar en un toque: crea la nueva y marca la anterior renovada = true', async () => {
    const { data: ant } = await sb.from('suscripciones_estado').select('*').eq('estado', 'por_vencer').single();
    idAnterior = ant.id;
    await page.getByRole('button', { name: 'Renovó: renovar ahora' }).click();
    await page.getByRole('heading', { name: '¡Renovado!' }).waitFor();
    const { data: vieja } = await sb.from('suscripciones').select('renovada').eq('id', ant.id).single();
    assert.equal(vieja.renovada, true);
    const { data: nueva } = await sb.from('suscripciones').select('*').eq('cliente_id', ant.cliente_id).eq('renovada', false).single();
    assert.equal(nueva.fecha_inicio, ant.fecha_vence, 'continúa desde la fecha de cobro');
    assert.equal(nueva.fecha_vence, sumar(ant.fecha_vence, 60));
    assert.equal(Number(nueva.tasa_bs), 1061.2);
    assert.equal(nueva.correo, ant.correo);
    await axe('renovado');
    await captura('06-renovado');
  });
  await paso('Deshacer renovación (por si fue un toque sin querer)', async () => {
    await page.getByRole('button', { name: 'Deshacer renovación' }).click();
    await page.getByRole('button', { name: 'Sí, deshacer' }).click();
    await aviso().getByText('Renovación deshecha.').waitFor();
    const { data } = await sb.from('suscripciones').select('id,renovada').eq('id', idAnterior).single();
    assert.equal(data.renovada, false);
    const { count } = await sb.from('suscripciones').select('id', { count: 'exact', head: true });
    assert.equal(count, 3);
    // Renueva de nuevo desde la ficha del cliente
    await page.getByRole('button', { name: /^Renovar \(60 días/ }).click();
    await page.getByRole('heading', { name: '¡Renovado!' }).waitFor();
  });

  // ---------- 9. Quitar servicio con ventas ----------
  await paso('Ajustes: quitar un servicio CON ventas lo desactiva (no lo borra) y se puede reactivar', async () => {
    await menu('Ajustes');
    await page.getByRole('button', { name: 'Quitar Netflix' }).click();
    await page.getByRole('button', { name: 'Sí, quitar' }).click();
    await aviso().getByText('"Netflix" tiene ventas: se desactivó (no se borró).').waitFor();
    const { data } = await sb.from('servicios').select('activo').eq('nombre', 'Netflix').single();
    assert.equal(data.activo, false);
    await menu('Inicio');
    await page.getByRole('button', { name: '+ Nuevo cliente' }).click();
    assert.equal(await page.locator('label.chip', { hasText: /^Netflix$/ }).count(), 0, 'no se ofrece en ventas nuevas');
    await menu('Ajustes');
    await page.getByRole('button', { name: 'Volver a activar Netflix' }).click();
    await aviso().getByText('Activado de nuevo.').waitFor();
  });

  // ---------- 8. Caja ----------
  await paso('Caja: capital = lo que costó; ganancia = pagado menos costo', async () => {
    await menu('Caja');
    // Costos: 2 + 4 + 7 + 4 (renovación) = 17. Ganancia: 1,5 + 2 + 3 + 2 = 8,5
    await page.locator('.monto', { hasText: '17 USDT' }).waitFor();
    await page.locator('.monto', { hasText: '8,5 USDT' }).waitFor();
    const { data: c } = await sb.from('caja').select('*').single();
    assert.equal(Number(c.capital_usdt), 17); assert.equal(Number(c.ganancia_disponible_usdt), 8.5);
    await axe('caja');
    await captura('07-caja');
  });
  await paso('Caja: no permite retirar más de lo disponible', async () => {
    await page.getByLabel('Monto a retirar (USDT)').fill('9');
    await page.getByRole('button', { name: 'Retirar', exact: true }).click();
    await page.locator('#error-form', { hasText: 'No puedes retirar más de lo disponible' }).waitFor();
    // Aunque alguien lo intentara saltándose la app, la base de datos lo rechaza:
    const { error } = await sb.from('retiros').insert({ monto_usdt: 9 });
    assert.ok(error && /No puedes retirar más de lo disponible/.test(error.message), 'la base de datos bloquea el exceso');
  });
  await paso('Caja: retiro válido y su historial', async () => {
    await page.getByLabel('Monto a retirar (USDT)').fill('5');
    await page.getByLabel('Nota (opcional)').fill('Prueba');
    await page.getByRole('button', { name: 'Retirar', exact: true }).click();
    await page.getByRole('button', { name: 'Sí, retirar' }).click();
    await aviso().getByText('Retiro de 5 USDT guardado.').waitFor();
    await page.locator('.monto', { hasText: '3,5 USDT' }).waitFor();
    await page.locator('.lista .item-nombre', { hasText: '5 USDT' }).waitFor();
    await page.getByRole('button', { name: /Poner todo \(3,5 USDT\)/ }).click();
    assert.equal(await page.getByLabel('Monto a retirar (USDT)').inputValue(), '3,5');
  });

  // ---------- Usar capital (1.1) ----------
  await paso('Caja: "Usar capital" no deja gastar más del capital disponible', async () => {
    await page.getByRole('button', { name: 'Usar capital' }).click();
    await page.getByLabel('Monto a usar (USDT)').fill('18');
    await page.getByRole('button', { name: 'Guardar uso de capital' }).click();
    await page.locator('#error-capital', { hasText: 'No puedes usar más capital del disponible. Disponible: 17 USDT.' }).waitFor();
    const { error } = await sb.from('usos_capital').insert({ monto_usdt: 18 });
    assert.ok(error && /No puedes usar más capital del disponible/.test(error.message), 'la base de datos bloquea el exceso');
    await axe('caja con usar capital');
    await captura('10-usar-capital');
  });
  await paso('Caja: registrar uso de capital con nota e historial', async () => {
    await page.getByLabel('Monto a usar (USDT)').fill('5');
    await page.getByLabel(/¿En qué lo usaste\?/).fill('Compra de cuentas');
    await limpiarAviso();
    await page.getByRole('button', { name: 'Guardar uso de capital' }).click();
    await page.getByRole('button', { name: 'Sí, registrar' }).click();
    await aviso().getByText('Uso de capital de 5 USDT guardado.').waitFor();
    await page.locator('.monto', { hasText: /^12 USDT$/ }).waitFor();
    await page.locator('#historial-capital .item-sub', { hasText: 'Compra de cuentas' }).waitFor();
    const { data: c } = await sb.from('caja').select('*').single();
    assert.equal(Number(c.capital_usado_usdt), 5); assert.equal(Number(c.capital_disponible_usdt), 12);
    assert.equal(Number(c.capital_usdt), 17, 'el capital total no cambia');
    assert.equal(Number(c.ganancia_disponible_usdt), 3.5, 'la ganancia no se toca');
  });

  // ---------- 3. Tasa manual ----------
  await paso('Tasa manual: si Binance falla se usa la tasa manual', async () => {
    await menu('Ajustes');
    await page.getByLabel('Mi tasa manual (Bs por 1 USDT)').fill('1000');
    await limpiarAviso();
    await page.getByRole('button', { name: 'Guardar tasa' }).click();
    await aviso().getByText(/Tasa guardada/).waitFor();
    binanceFalla = true;
    await page.getByRole('button', { name: 'Leer tasa de Binance ahora' }).click();
    await aviso().getByText('Binance no respondió. Se usa tu tasa manual.').waitFor();
    await page.getByRole('button', { name: /Tasa de hoy: 1 USDT igual a 1\.000 bolívares\. Manual/ }).waitFor();
    await captura('08-ajustes');
  });
  await paso('Tasa manual: "usar siempre" ignora Binance y la venta guarda esa tasa', async () => {
    binanceFalla = false;
    await page.getByLabel('Mi tasa manual (Bs por 1 USDT)').fill('1.050,5');
    await page.getByLabel(/Usar siempre mi tasa manual/).check();
    await limpiarAviso();
    await page.getByRole('button', { name: 'Guardar tasa' }).click();
    await aviso().getByText('Tasa guardada. Ahora se usa: 1.050,5 Bs por USDT.').waitFor();
    const { data: aj } = await sb.from('ajustes').select('*').single();
    assert.equal(Number(aj.tasa_manual_bs), 1050.5); assert.equal(aj.usar_tasa_manual, true);
    await menu('Inicio');
    await page.getByRole('button', { name: /^María Pérez\./ }).click();
    await page.getByRole('button', { name: 'Venderle otro servicio' }).click();
    assert.equal(await page.getByLabel('Tasa: bolívares por 1 USDT').inputValue(), '1050.5');
    await chip('form', 'Disney'); await chip('form', '180 días'); await chip('form', 'Pago móvil');
    await page.getByLabel('Me pagó (USDT)').fill('20'); await page.getByLabel('Me costó (USDT)').fill('12');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.getByRole('heading', { name: 'Entregar datos' }).waitFor();
    const { data: s } = await sb.from('suscripciones').select('tasa_bs,plazo_dias').eq('plazo_dias', 180).single();
    assert.equal(Number(s.tasa_bs), 1050.5);
    // vuelve a Binance
    await menu('Ajustes');
    await page.getByLabel(/Usar siempre mi tasa manual/).uncheck();
    await limpiarAviso();
    await page.getByRole('button', { name: 'Guardar tasa' }).click();
    await page.getByRole('button', { name: /De Binance/ }).waitFor();
  });

  await paso('Editar cliente (nombre y teléfono)', async () => {
    await menu('Inicio');
    await page.getByRole('button', { name: /^Ana Torres\./ }).click();
    await page.getByRole('button', { name: 'Editar cliente' }).click();
    await page.getByLabel('Nombre y apellido').fill('Ana Torres Ruiz');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await aviso().getByText('Cliente actualizado.').waitFor();
    await page.getByRole('heading', { name: 'Ana Torres Ruiz' }).waitFor();
    await axe('detalle');
    await captura('09-detalle');
  });

  await paso('Sincronizado: lo guardado desde otro lugar aparece al actualizar', async () => {
    const { data: m } = await sb.from('metodos_pago').insert({ nombre: 'Efectivo' }).select().single();
    assert.ok(m.id);
    await menu('Ajustes');
    await menu('Inicio');
    await page.getByRole('button', { name: 'Actualizar datos' }).click();
    await aviso().getByText('Datos actualizados.').waitFor();
    await menu('Ajustes');
    await page.locator('.opcion-nombre', { hasText: /^Efectivo$/ }).waitFor();
  });

  // ---------- Eliminar (1.1) ----------
  await paso('Eliminar una venta (renovación): pide confirmación, la anterior vuelve a quedar pendiente y la caja se recalcula', async () => {
    let c0 = (await sb.from('caja').select('*').single()).data;
    assert.equal(Number(c0.capital_disponible_usdt), 24); assert.equal(Number(c0.ganancia_disponible_usdt), 11.5);
    await menu('Inicio');
    await page.getByRole('button', { name: /^José Gómez\./ }).click();
    await page.getByRole('button', { name: 'Eliminar esta venta' }).click();
    const txt = await page.locator('dialog p').textContent();
    assert.match(txt, /capital disponible 20 USDT, ganancia disponible 9,5 USDT/);
    assert.match(txt, /vuelve a quedar pendiente/);
    await captura('11-confirmar-eliminar');
    await page.getByRole('button', { name: 'No, cancelar' }).click();
    assert.equal((await sb.from('suscripciones').select('id', { count: 'exact', head: true })).count, 5, 'cancelar no borra nada');
    await page.getByRole('button', { name: 'Eliminar esta venta' }).click();
    await limpiarAviso();
    await page.getByRole('button', { name: 'Sí, eliminar venta' }).click();
    await aviso().getByText('Venta eliminada. La caja se recalculó.').waitFor();
    const { data: jose } = await sb.from('suscripciones').select('renovada, clientes!inner(nombre)').eq('clientes.nombre', 'José Gómez');
    assert.equal(jose.length, 1); assert.equal(jose[0].renovada, false);
    const c1 = (await sb.from('caja').select('*').single()).data;
    assert.equal(Number(c1.capital_disponible_usdt), 20); assert.equal(Number(c1.ganancia_disponible_usdt), 9.5);
    await page.getByRole('heading', { name: 'José Gómez' }).waitFor();
  });
  await paso('Eliminar un cliente con todas sus ventas (y su foto), con confirmación', async () => {
    await menu('Inicio');
    await page.getByRole('button', { name: /^Ana Torres Ruiz\./ }).click();
    await page.getByRole('button', { name: 'Eliminar cliente y todas sus ventas' }).click();
    assert.match(await page.locator('dialog p').textContent(), /¿Eliminar a Ana Torres Ruiz y sus 1 venta\?/);
    await limpiarAviso();
    await page.getByRole('button', { name: 'Sí, eliminar cliente' }).click();
    await aviso().getByText('Ana Torres Ruiz fue eliminado. La caja se recalculó.').waitFor();
    const { data: cl } = await sb.from('clientes').select('nombre');
    assert.ok(!cl.some((x) => x.nombre.startsWith('Ana')));
    const c = (await sb.from('caja').select('*').single()).data;
    assert.equal(Number(c.capital_disponible_usdt), 13); assert.equal(Number(c.ganancia_disponible_usdt), 6.5);
    await menu('Caja');
    await page.locator('.monto', { hasText: /^13 USDT$/ }).waitFor();
    await page.locator('.monto', { hasText: /^6,5 USDT$/ }).waitFor();
  });
  await paso('Eliminar: avisa si la caja quedaría en negativo (dinero ya retirado)', async () => {
    await menu('Inicio');
    await page.getByRole('button', { name: /^María Pérez\. Disney/ }).click();
    await page.getByRole('button', { name: 'Eliminar esta venta' }).click();
    assert.match(await page.locator('dialog p').textContent(), /Atención: ya retiraste o usaste parte de ese dinero/);
    await page.getByRole('button', { name: 'No, cancelar' }).click();
  });
  await paso('Eliminar el último cliente borra también su foto del almacenamiento', async () => {
    await menu('Inicio');
    await page.getByRole('button', { name: /^María Pérez\. Netflix/ }).click();
    await page.getByRole('button', { name: 'Eliminar cliente y todas sus ventas' }).click();
    assert.match(await page.locator('dialog p').textContent(), /sus 2 ventas/);
    await page.getByRole('button', { name: 'Sí, eliminar cliente' }).click();
    await aviso().getByText(/María Pérez fue eliminado/).waitFor();
    const { data: arch } = await sb.storage.from('imagenes').list(user.id);
    assert.equal(arch.length, 0, 'foto borrada');
  });

  await paso('Cerrar sesión', async () => {
    await menu('Ajustes');
    await page.getByText('Núcleo Play, versión 1.1').waitFor();
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await page.getByRole('button', { name: 'Sí, salir' }).click();
    await page.getByRole('heading', { name: 'Entrar' }).waitFor();
  });

  await paso('Sin errores de programación en la consola', async () => {
    assert.deepEqual(erroresConsola, []);
  });

  await navegador.close();
  fs.writeFileSync(path.join(CAPTURAS, 'resultados.txt'), resultados.join('\n'));
  console.log(`\nTODO BIEN: ${pasos} pruebas`);
})().catch(async (e) => {
  fs.writeFileSync(path.join(CAPTURAS, 'resultados.txt'), resultados.join('\n'));
  console.error('FALLÓ:', e.message);
  process.exit(1);
});
