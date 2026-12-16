import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import './estilos.css';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Clipboard } from '@capacitor/clipboard';
import * as D from './datos.js';
import { tasaBinance, tasaGuardada } from './tasa.js';
import { prepararNotificaciones, sincronizarNotificaciones, permisoNotificaciones, notificacionDePrueba } from './notificaciones.js';
import {
  esc, fmt, usdt, bs, aNumero, hoyCaracas, sumarDias, fechaLarga, fechaConAnio, fechaHora,
  cuandoVence, mensajeAviso, mensajeDatos, enlaceWhatsApp, telefonoWhatsApp,
} from './util.js';

const PLAZOS = [30, 60, 90, 180];
const ESTADOS = {
  activo: { txt: 'Activo', cls: 'ok' },
  por_vencer: { txt: 'Por vencer', cls: 'aviso' },
  vencido: { txt: 'Vencido', cls: 'mal' },
};

const $app = document.getElementById('app');
const $vivo = document.getElementById('aviso-vivo');

// ---------------- Estado ----------------
const E = {
  usuario: null,
  pantalla: 'cargando',
  params: {},
  pila: [],
  datos: null,
  cargando: false,
  tasa: { valor: null, fuente: null, nota: '' },
  filtro: 'todos',
  busqueda: '',
  editando: null, // {tabla, id}
  permisoNotif: null,
};

// ---------------- Ayudas ----------------
let tiempoAviso;
function avisar(texto, tipo = 'ok') {
  clearTimeout(tiempoAviso);
  $vivo.setAttribute('aria-live', tipo === 'error' ? 'assertive' : 'polite');
  $vivo.className = 'toast visible ' + tipo;
  $vivo.textContent = texto;
  tiempoAviso = setTimeout(() => { $vivo.className = 'toast'; $vivo.textContent = ''; }, tipo === 'error' ? 7000 : 4000);
}

const porId = (lista, id) => (lista || []).find((x) => x.id === id);

function enriquecer(s) {
  const d = E.datos;
  const c = porId(d.clientes, s.cliente_id) || {};
  return {
    ...s,
    cliente: c,
    cliente_nombre: c.nombre || 'Cliente',
    servicio_nombre: porId(d.servicios, s.servicio_id)?.nombre || 'Servicio',
    metodo_nombre: porId(d.metodos, s.metodo_pago_id)?.nombre || '—',
    foto: c.imagen_path ? d.fotos[c.imagen_path] : null,
  };
}

function actuales() {
  if (!E.datos) return [];
  const orden = { por_vencer: 0, vencido: 1, activo: 2 };
  return E.datos.actuales.map(enriquecer)
    .sort((a, b) => orden[a.estado] - orden[b.estado] || a.fecha_vence.localeCompare(b.fecha_vence));
}

function suscripcion(id) {
  const s = E.datos?.actuales.find((x) => x.id === id) || E.datos?.historial.find((x) => x.id === id);
  if (!s) return null;
  const full = { ...(E.datos.historial.find((x) => x.id === id) || {}), ...s };
  if (!full.estado) full.estado = full.renovada ? 'renovada' : 'activo';
  return enriquecer(full);
}

function foto(s, tam = 'chica') {
  const nombre = s.cliente_nombre || s.nombre || '';
  const url = s.foto !== undefined ? s.foto : (s.imagen_path ? E.datos.fotos[s.imagen_path] : null);
  if (url) return `<img class="foto ${tam}" src="${esc(url)}" alt="">`;
  const ini = nombre.split(/\s+/).map((p) => p[0] || '').join('').slice(0, 2).toUpperCase();
  return `<span class="foto ${tam} iniciales" aria-hidden="true">${esc(ini)}</span>`;
}

const tasaActual = () => E.tasa.valor;
const enBs = (montoUsdt, tasa = tasaActual()) => (tasa ? bs(montoUsdt * tasa) : 'sin tasa');

function opcionesActivas(lista, seleccionado) {
  return (lista || []).filter((o) => o.activo || o.id === seleccionado);
}

function grupoOpciones(nombre, titulo, opciones, seleccionado) {
  if (!opciones.length) {
    return `<fieldset class="grupo"><legend>${titulo}</legend>
      <p class="nota">Aún no tienes opciones. Agrégalas en <button type="button" class="enlace" data-ir="ajustes">Ajustes</button>.</p></fieldset>`;
  }
  return `<fieldset class="grupo"><legend>${titulo}</legend><div class="chips">
    ${opciones.map((o) => `<label class="chip"><input type="radio" name="${nombre}" value="${esc(o.value)}" ${String(o.value) === String(seleccionado) ? 'checked' : ''} required><span>${esc(o.label)}</span></label>`).join('')}
  </div></fieldset>`;
}

function campo(nombre, etiqueta, valor = '', extra = '') {
  return `<label class="campo"><span>${etiqueta}</span><input name="${nombre}" value="${esc(valor)}" ${extra}></label>`;
}

// ---------------- Navegación ----------------
function ir(pantalla, params = {}, { reemplazar = false } = {}) {
  if (!reemplazar && E.pantalla !== 'cargando' && E.pantalla !== 'login') E.pila.push({ pantalla: E.pantalla, params: E.params });
  if (['inicio', 'entregar', 'caja', 'ajustes'].includes(pantalla) && !params.sub) E.pila = [];
  E.pantalla = pantalla;
  E.params = params;
  E.editando = null;
  E.formCapital = false;
  dibujar(true);
}

function volver() {
  const prev = E.pila.pop();
  if (prev) { E.pantalla = prev.pantalla; E.params = prev.params; dibujar(true); return true; }
  if (E.pantalla !== 'inicio' && E.usuario) { ir('inicio'); return true; }
  return false;
}

// ---------------- Carga de datos ----------------
async function recargar({ silencioso = false } = {}) {
  if (!E.usuario) return;
  E.cargando = true;
  try {
    E.datos = await D.cargarTodo();
    await calcularTasa();
    sincronizarNotificaciones(actuales()).then((r) => { E.notifResultado = r; });
  } catch (e) {
    if (!silencioso) avisar(D.mensajeError(e), 'error');
  } finally {
    E.cargando = false;
  }
}

async function calcularTasa({ forzarBinance = false } = {}) {
  const aj = E.datos?.ajustes;
  const manual = aj?.tasa_manual_bs ? Number(aj.tasa_manual_bs) : null;
  if (aj?.usar_tasa_manual && manual && !forzarBinance) {
    E.tasa = { valor: manual, fuente: 'manual', nota: 'Tasa manual (la escribiste tú)' };
    return;
  }
  try {
    const t = await tasaBinance();
    E.tasa = { valor: t, fuente: 'binance', nota: 'Binance P2P, promedio de los 5 mejores anuncios' };
  } catch (e) {
    console.warn('tasa', e);
    if (manual) {
      E.tasa = { valor: manual, fuente: 'manual', nota: 'Binance no respondió. Se usa tu tasa manual.' };
    } else {
      const g = tasaGuardada();
      if (g) E.tasa = { valor: g.tasa, fuente: 'guardada', nota: `Binance no respondió. Última tasa leída: ${fechaHora(g.en)}.` };
      else E.tasa = { valor: null, fuente: null, nota: 'Binance no respondió. Escribe tu tasa manual en Ajustes.' };
    }
  }
}

// ---------------- Dibujo ----------------
function dibujar(cambioPantalla = false) {
  const p = E.pantalla;
  let html;
  if (p === 'cargando') html = `<main class="centro"><p class="cargando" role="status">Cargando…</p></main>`;
  else if (p === 'login') html = vistaLogin();
  else html = marco(VISTAS[p] ? VISTAS[p]() : vistaInicio());
  $app.innerHTML = html;
  if (cambioPantalla) {
    window.scrollTo(0, 0);
    const main = document.querySelector('main');
    if (main) main.scrollTop = 0;
    const titulo = document.querySelector('main h2, main h1');
    if (titulo) { titulo.setAttribute('tabindex', '-1'); titulo.focus({ preventScroll: true }); }
    document.title = (titulo?.textContent || 'Inicio') + ' · Núcleo Play';
  }
  actualizarResumenes();
}

function marco(contenido) {
  const t = E.tasa;
  const tasaTxt = t.valor ? `USDT ${fmt(t.valor)} Bs` : 'Sin tasa';
  const tasaLabel = t.valor
    ? `Tasa de hoy: 1 USDT igual a ${fmt(t.valor)} bolívares. ${t.fuente === 'binance' ? 'De Binance.' : t.fuente === 'manual' ? 'Manual.' : 'Última guardada.'} Toca para cambiarla.`
    : 'No hay tasa. Toca para escribir una tasa manual.';
  const tabs = [['inicio', 'Inicio'], ['entregar', 'Entregar'], ['caja', 'Caja'], ['ajustes', 'Ajustes']];
  const raiz = E.pila.length === 0 && ['inicio', 'entregar', 'caja', 'ajustes'].includes(E.pantalla) && !E.params.sub;
  return `
  <header class="barra">
    <h1 class="marca">Núcleo <span>Play</span></h1>
    <button class="chip-tasa ${t.valor ? '' : 'sin'}" data-ir="ajustes" aria-label="${esc(tasaLabel)}">${esc(tasaTxt)}</button>
  </header>
  ${raiz ? '' : `<div class="volver-fila"><button class="btn-volver" data-accion="volver"><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path d="M15 18l-6-6 6-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>Volver</button></div>`}
  <main id="contenido">${contenido}</main>
  <nav class="menu" aria-label="Menú principal">
    ${tabs.map(([id, txt]) => `<button data-ir="${id}" ${E.pantalla === id || (id === 'inicio' && !tabs.some(([x]) => x === E.pantalla)) ? 'aria-current="page" class="activo"' : ''}>${txt}</button>`).join('')}
  </nav>`;
}

// ----- Login -----
function vistaLogin() {
  return `<main class="login">
    <h1 class="marca grande">Núcleo <span>Play</span></h1>
    <form data-form="login" class="pila" novalidate>
      <h2>Entrar</h2>
      ${campo('correo', 'Correo', '', 'type="email" autocomplete="email" inputmode="email" required')}
      <div class="campo"><label for="clave-login">Contraseña</label>
        <span class="con-boton"><input id="clave-login" name="clave" type="password" autocomplete="current-password" required>
        <button type="button" class="btn-ver" data-accion="ver-clave" aria-label="Mostrar contraseña">Mostrar</button></span></div>
      <p class="error" id="error-login" role="alert"></p>
      <button class="btn primario" type="submit">Entrar</button>
    </form>
  </main>`;
}

// ----- Inicio -----
function vistaInicio() {
  if (!E.datos) return `<p class="cargando" role="status">Cargando…</p>`;
  const todas = actuales();
  const cuenta = { activo: 0, por_vencer: 0, vencido: 0 };
  todas.forEach((s) => { cuenta[s.estado]++; });
  const porVencer = todas.filter((s) => s.estado === 'por_vencer');

  const sinConfig = !E.datos.servicios.some((s) => s.activo) || !E.datos.metodos.some((m) => m.activo);

  return `
  <h2 class="oculto">Inicio</h2>
  ${sinConfig ? `<section class="tarjeta dorada pila">
      <p>Para empezar, agrega tus <b>servicios</b> y tus <b>métodos de pago</b>.</p>
      <button class="btn dorado" data-ir="ajustes">Ir a Ajustes</button></section>` : ''}
  ${porVencer.map((s) => `
    <section class="tarjeta alerta pila" aria-label="Notificación: ${esc(s.cliente_nombre)} por vencer">
      <p class="etiqueta-alerta"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M14 21h-4"/></svg> Por vencer</p>
      <p class="texto-grande"><b>${esc(s.cliente_nombre)}</b> pasó a "por vencer". Su ${esc(s.servicio_nombre)} vence ${cuandoVence(s.fecha_vence)} (${fechaLarga(s.fecha_vence)}).</p>
      <button class="btn dorado" data-ir="aviso" data-sub="${s.id}">Avisar por WhatsApp</button>
      <button class="btn secundario" data-accion="renovar" data-sub="${s.id}">Renovar</button>
    </section>`).join('')}
  <div class="contadores" role="group" aria-label="Filtrar clientes por estado">
    ${[['activo', 'Activos'], ['por_vencer', 'Por vencer'], ['vencido', 'Vencidos']].map(([k, t]) => `
      <button class="contador ${ESTADOS[k].cls}" data-accion="filtro" data-valor="${k}" aria-pressed="${E.filtro === k}">
        <span class="num">${cuenta[k]}</span><span>${t}</span></button>`).join('')}
  </div>
  <button class="btn primario" data-ir="nuevo">+ Nuevo cliente</button>
  <div class="fila-titulo">
    <h3>${E.filtro === 'todos' ? 'Clientes' : 'Clientes: ' + ESTADOS[E.filtro].txt.toLowerCase()}</h3>
    ${E.filtro !== 'todos' ? '<button class="btn-chico" data-accion="filtro" data-valor="todos">Ver todos</button>' : ''}
  </div>
  <label class="campo"><span>Buscar cliente</span><input type="search" data-accion="buscar" value="${esc(E.busqueda)}" placeholder="Nombre, teléfono o servicio"></label>
  <ul class="lista" id="lista-clientes">${listaInicio(todas)}</ul>
  <button class="btn secundario" data-accion="actualizar">Actualizar datos</button>`;
}

function listaInicio(todas) {
  const q = E.busqueda.trim().toLowerCase();
  const lista = todas.filter((s) => (E.filtro === 'todos' || s.estado === E.filtro) &&
    (!q || `${s.cliente_nombre} ${s.cliente.telefono || ''} ${s.servicio_nombre}`.toLowerCase().includes(q)));
  if (!lista.length) return `<li class="vacio">${todas.length ? 'No hay clientes con ese filtro.' : 'Todavía no tienes clientes. Toca “Nuevo cliente”.'}</li>`;
  return lista.map((s) => `
      <li><button class="item" data-ir="detalle" data-sub="${s.id}"
        aria-label="${esc(`${s.cliente_nombre}. ${s.servicio_nombre}. ${ESTADOS[s.estado].txt}. Vence el ${fechaLarga(s.fecha_vence)}.`)}">
        ${foto(s)}
        <span class="item-texto"><span class="item-nombre">${esc(s.cliente_nombre)}</span>
        <span class="item-sub">${esc(s.servicio_nombre)} · vence ${fechaLarga(s.fecha_vence)}</span></span>
        <span class="estado ${ESTADOS[s.estado].cls}">${ESTADOS[s.estado].txt}</span>
      </button></li>`).join('');
}

/** Muestra el mensaje como se ve en WhatsApp: *texto* en negrita. */
function comoWhatsApp(texto) {
  return esc(texto).replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
}

// ----- Nuevo cliente / nueva venta -----
function vistaNuevo() {
  const d = E.datos;
  const clienteId = E.params.cliente;
  const cliente = clienteId ? porId(d.clientes, clienteId) : null;
  const servicios = opcionesActivas(d.servicios).map((s) => ({ value: s.id, label: s.nombre }));
  const metodos = opcionesActivas(d.metodos).map((m) => ({ value: m.id, label: m.nombre }));
  return `
  <h2>${cliente ? 'Nueva venta para ' + esc(cliente.nombre) : 'Nuevo cliente'}</h2>
  <form data-form="nuevo" class="pila" novalidate>
    ${cliente ? '' : `
    <div class="fila-foto">
      <img id="vista-foto" class="foto grande" alt="Imagen elegida para el cliente" hidden>
      <label class="btn secundario archivo">Agregar imagen (opcional)
        <input type="file" name="foto" accept="image/*" data-accion="elegir-foto"></label>
    </div>
    ${campo('nombre', 'Nombre y apellido', '', 'autocomplete="off" autocapitalize="words" required')}
    ${campo('telefono', 'Teléfono (WhatsApp)', '', 'type="tel" inputmode="tel" autocomplete="off" placeholder="0414 1234567"')}`}
    ${grupoOpciones('servicio', 'Servicio', servicios, servicios.length === 1 ? servicios[0].value : '')}
    ${grupoOpciones('plazo', 'Plazo', PLAZOS.map((p) => ({ value: p, label: `${p} días` })), 30)}
    ${grupoOpciones('metodo', 'Método de pago', metodos, metodos.length === 1 ? metodos[0].value : '')}
    ${campo('precio', 'Me pagó (USDT)', '', 'inputmode="decimal" autocomplete="off" required data-calc')}
    ${campo('costo', 'Me costó (USDT)', '', 'inputmode="decimal" autocomplete="off" required data-calc')}
    ${campo('tasa', 'Tasa: bolívares por 1 USDT', tasaActual() ? String(tasaActual()) : '', 'inputmode="decimal" autocomplete="off" required data-calc')}
    <p class="nota">${esc(E.tasa.nota || '')} Puedes cambiarla para esta venta.</p>
    <div class="resumen" id="resumen-venta" aria-live="polite"></div>
    <p class="error" id="error-form" role="alert"></p>
    <button class="btn primario" type="submit">Guardar</button>
  </form>`;
}

function resumenVenta(form) {
  const precio = aNumero(form.precio.value);
  const costo = aNumero(form.costo.value);
  const tasa = aNumero(form.tasa?.value);
  const p = Number.isFinite(precio) ? precio : 0;
  const c = Number.isFinite(costo) ? costo : 0;
  const t = Number.isFinite(tasa) && tasa > 0 ? tasa : null;
  return `
    <div class="linea"><span>Cobro en Bs</span><b>${t ? bs(p * t) : '—'}</b></div>
    <div class="linea"><span>Capital (lo que te costó)</span><b>${usdt(c)}</b></div>
    <div class="linea ganancia"><span>Ganancia (lo que te queda)</span><b>${usdt(p - c)}</b></div>
    ${t ? `<div class="linea"><span>Ganancia en Bs</span><b>${bs((p - c) * t)}</b></div>` : ''}`;
}

function actualizarResumenes() {
  const f = document.querySelector('form[data-form="nuevo"], form[data-form="editar-venta"]');
  const r = document.getElementById('resumen-venta');
  if (f && r) r.innerHTML = resumenVenta(f);
  const fe = document.querySelector('form[data-form="entregar"]');
  const m = document.getElementById('mensaje-datos');
  if (fe && m) m.innerHTML = comoWhatsApp(textoEntrega(fe));
  document.querySelectorAll('form[data-form="retiro"], form[data-form="capital"]').forEach((fr) => {
    const rb = fr.querySelector('.equiv-bs');
    const v = aNumero(fr.monto.value);
    if (rb) rb.textContent = Number.isFinite(v) && v > 0 && tasaActual() ? `Equivale a ${bs(v * tasaActual())}` : '';
  });
}

function leerVenta(form) {
  const precio = aNumero(form.precio.value);
  const costo = aNumero(form.costo.value);
  const tasa = aNumero(form.tasa.value);
  const servicio = form.querySelector('input[name="servicio"]:checked')?.value;
  const metodo = form.querySelector('input[name="metodo"]:checked')?.value;
  const plazo = Number(form.querySelector('input[name="plazo"]:checked')?.value);
  if (!servicio) return { error: 'Elige el servicio.' };
  if (!PLAZOS.includes(plazo)) return { error: 'Elige el plazo.' };
  if (!metodo) return { error: 'Elige el método de pago.' };
  if (!Number.isFinite(precio) || precio < 0) return { error: 'Escribe cuánto te pagó, en USDT. Ejemplo: 3,5' };
  if (!Number.isFinite(costo) || costo < 0) return { error: 'Escribe cuánto te costó, en USDT. Ejemplo: 2' };
  if (!Number.isFinite(tasa) || tasa <= 0) return { error: 'Escribe la tasa: cuántos bolívares vale 1 USDT.' };
  return { venta: { servicio_id: servicio, metodo_pago_id: metodo, plazo_dias: plazo, precio_usdt: precio, costo_usdt: costo, tasa_bs: tasa } };
}

// ----- Detalle -----
function vistaDetalle() {
  const s = suscripcion(E.params.sub);
  if (!s) return `<h2>No encontrado</h2><p>Esta venta ya no existe.</p>`;
  const c = s.cliente;
  const historial = E.datos.historial.filter((h) => h.cliente_id === s.cliente_id && h.id !== s.id).map(enriquecer);
  const otras = actuales().filter((x) => x.cliente_id === s.cliente_id && x.id !== s.id);
  const tieneDatos = s.correo || s.contrasena || s.perfil || s.pin;
  return `
  <div class="cabecera-cliente">${foto(s, 'grande')}
    <div><h2>${esc(s.cliente_nombre)}</h2>
    ${c.telefono ? `<p class="texto-grande">${esc(c.telefono)}</p>` : '<p class="nota">Sin teléfono</p>'}</div>
  </div>
  <section class="tarjeta pila">
    <div class="fila-titulo"><h3>${esc(s.servicio_nombre)}</h3>
      ${s.renovada ? '<span class="estado">Renovada</span>' : `<span class="estado ${ESTADOS[s.estado].cls}">${ESTADOS[s.estado].txt}</span>`}</div>
    <dl class="datos">
      <div><dt>Plazo</dt><dd>${s.plazo_dias} días</dd></div>
      <div><dt>Desde</dt><dd>${fechaConAnio(s.fecha_inicio)}</dd></div>
      <div><dt>Vence (fecha de cobro)</dt><dd>${fechaConAnio(s.fecha_vence)}, ${cuandoVence(s.fecha_vence)}</dd></div>
      <div><dt>Me pagó</dt><dd>${usdt(s.precio_usdt)} (${bs(s.precio_usdt * s.tasa_bs)})</dd></div>
      <div><dt>Me costó (capital)</dt><dd>${usdt(s.costo_usdt)}</dd></div>
      <div><dt>Ganancia</dt><dd class="dorado-txt">${usdt(s.ganancia_usdt)}</dd></div>
      <div><dt>Método de pago</dt><dd>${esc(s.metodo_nombre)}</dd></div>
      <div><dt>Tasa de esa venta</dt><dd>${fmt(s.tasa_bs)} Bs por USDT</dd></div>
      <div><dt>Datos de acceso</dt><dd>${tieneDatos ? 'Guardados' : 'Aún no entregados'}</dd></div>
    </dl>
  </section>
  ${s.renovada ? '<p class="nota">Esta venta ya fue renovada.</p>' : `
  <button class="btn dorado" data-ir="aviso" data-sub="${s.id}">Avisar por WhatsApp</button>
  <button class="btn primario" data-ir="entregar" data-sub="${s.id}">Entregar datos</button>
  <button class="btn primario" data-accion="renovar" data-sub="${s.id}">Renovar (${s.plazo_dias} días, ${usdt(s.precio_usdt)})</button>`}
  <button class="btn secundario" data-ir="editar-venta" data-sub="${s.id}">Corregir montos de esta venta</button>
  <button class="btn secundario" data-ir="editar-cliente" data-cliente="${s.cliente_id}">Editar cliente</button>
  <button class="btn secundario" data-ir="nuevo" data-cliente="${s.cliente_id}">Venderle otro servicio</button>
  <button class="btn peligro" data-accion="eliminar-venta" data-sub="${s.id}">Eliminar esta venta</button>
  <button class="btn peligro" data-accion="eliminar-cliente" data-cliente="${s.cliente_id}">Eliminar cliente y todas sus ventas</button>
  ${otras.length ? `<h3>Otros servicios activos</h3><ul class="lista">${otras.map((o) => `
    <li><button class="item" data-ir="detalle" data-sub="${o.id}">${esc(o.servicio_nombre)} · vence ${fechaLarga(o.fecha_vence)}<span class="estado ${ESTADOS[o.estado].cls}">${ESTADOS[o.estado].txt}</span></button></li>`).join('')}</ul>` : ''}
  ${historial.length ? `<h3>Historial</h3><ul class="lista">${historial.map((h) => `
    <li><button class="item" data-ir="detalle" data-sub="${h.id}">${esc(h.servicio_nombre)}: ${fechaLarga(h.fecha_inicio)} al ${fechaConAnio(h.fecha_vence)} · ${usdt(h.precio_usdt)}${h.renovada ? ' · renovada' : ''}</button></li>`).join('')}</ul>` : ''}`;
}

// ----- Aviso -----
function textoAviso(s) {
  return mensajeAviso({ nombre: s.cliente_nombre, servicio: s.servicio_nombre, fechaVence: s.fecha_vence, precio: Number(s.precio_usdt), tasa: tasaActual() });
}

function vistaAviso() {
  const s = suscripcion(E.params.sub);
  if (!s) return `<h2>No encontrado</h2>`;
  return `
  <h2>Aviso de renovación</h2>
  <p class="texto-grande">Para <b>${esc(s.cliente_nombre)}</b>${s.cliente.telefono ? ` (${esc(s.cliente.telefono)})` : ''}</p>
  <div class="burbuja" id="mensaje-aviso">${comoWhatsApp(textoAviso(s))}</div>
  ${s.cliente.telefono ? '' : '<p class="nota">Este cliente no tiene teléfono. WhatsApp te pedirá elegir el contacto.</p>'}
  <button class="btn whatsapp" data-accion="whatsapp" data-tipo="aviso" data-sub="${s.id}">Enviar por WhatsApp</button>
  <button class="btn secundario" data-accion="copiar" data-tipo="aviso" data-sub="${s.id}">Copiar mensaje</button>
  <button class="btn primario" data-accion="renovar" data-sub="${s.id}">Renovó: renovar ahora</button>`;
}

// ----- Entregar -----
function textoEntrega(form) {
  const s = suscripcion(E.params.sub);
  return mensajeDatos({
    servicio: s?.servicio_nombre || '', correo: form.correo.value.trim(), contrasena: form.contrasena.value.trim(),
    perfil: form.perfil.value.trim(), pin: form.pin.value.trim(), fechaVence: s?.fecha_vence,
  });
}

function vistaEntregar() {
  if (!E.datos) return '<p class="cargando">Cargando…</p>';
  if (!E.params.sub) {
    const lista = actuales();
    return `<h2>Entregar datos</h2>
    <p class="texto-grande">¿A qué cliente le vas a entregar los datos?</p>
    <ul class="lista">${lista.length ? lista.map((s) => `
      <li><button class="item" data-ir="entregar" data-sub="${s.id}" aria-label="${esc(`${s.cliente_nombre}, ${s.servicio_nombre}`)}">${foto(s)}
        <span class="item-texto"><span class="item-nombre">${esc(s.cliente_nombre)}</span><span class="item-sub">${esc(s.servicio_nombre)}</span></span></button></li>`).join('')
      : '<li class="vacio">Todavía no tienes clientes.</li>'}</ul>`;
  }
  const s = suscripcion(E.params.sub);
  if (!s) return `<h2>No encontrado</h2>`;
  return `
  <h2>Entregar datos</h2>
  <p class="texto-grande"><b>${esc(s.cliente_nombre)}</b> · ${esc(s.servicio_nombre)}</p>
  <form data-form="entregar" class="pila" novalidate>
    ${campo('correo', 'Correo de la cuenta', s.correo || '', 'type="text" inputmode="email" autocomplete="off" autocapitalize="none" spellcheck="false" data-calc')}
    ${campo('contrasena', 'Contraseña', s.contrasena || '', 'type="text" autocomplete="off" autocapitalize="none" spellcheck="false" data-calc')}
    ${campo('perfil', 'Perfil o usuario', s.perfil || '', 'autocomplete="off" data-calc')}
    ${campo('pin', 'PIN', s.pin || '', 'inputmode="numeric" autocomplete="off" data-calc')}
    <p class="nota">Así le llega al cliente:</p>
    <div class="burbuja" id="mensaje-datos" aria-live="off"></div>
    <p class="error" id="error-form" role="alert"></p>
    <button class="btn whatsapp" type="submit" data-envio="whatsapp">Guardar y enviar por WhatsApp</button>
    <button class="btn secundario" type="submit" data-envio="copiar">Guardar y copiar mensaje</button>
    <button class="btn secundario" type="submit" data-envio="solo">Solo guardar</button>
  </form>`;
}

// ----- Renovado -----
function vistaRenovado() {
  const s = suscripcion(E.params.sub);
  if (!s) return `<h2>No encontrado</h2>`;
  return `
  <h2>¡Renovado!</h2>
  <section class="tarjeta dorada pila">
    <p class="texto-grande"><b>${esc(s.cliente_nombre)}</b> renovó ${esc(s.servicio_nombre)} por ${s.plazo_dias} días.</p>
    <p class="texto-grande">Nuevo vencimiento: <b>${fechaConAnio(s.fecha_vence)}</b>.</p>
    <p>Cobro: ${usdt(s.precio_usdt)} (${bs(s.precio_usdt * s.tasa_bs)}) · Ganancia: ${usdt(s.ganancia_usdt)}</p>
  </section>
  <button class="btn whatsapp" data-ir="entregar" data-sub="${s.id}">Entregar datos</button>
  <button class="btn secundario" data-ir="editar-venta" data-sub="${s.id}">Cambiar montos o plazo de esta renovación</button>
  <button class="btn peligro" data-accion="deshacer" data-sub="${s.id}" data-anterior="${E.params.anterior}">Deshacer renovación</button>
  <button class="btn secundario" data-ir="inicio">Ir al inicio</button>`;
}

// ----- Editar venta -----
function vistaEditarVenta() {
  const s = suscripcion(E.params.sub);
  if (!s) return `<h2>No encontrado</h2>`;
  const d = E.datos;
  return `
  <h2>Corregir venta</h2>
  <p class="texto-grande"><b>${esc(s.cliente_nombre)}</b></p>
  <form data-form="editar-venta" class="pila" novalidate>
    ${grupoOpciones('servicio', 'Servicio', opcionesActivas(d.servicios, s.servicio_id).map((x) => ({ value: x.id, label: x.nombre })), s.servicio_id)}
    ${grupoOpciones('plazo', 'Plazo', PLAZOS.map((p) => ({ value: p, label: `${p} días` })), s.plazo_dias)}
    ${grupoOpciones('metodo', 'Método de pago', opcionesActivas(d.metodos, s.metodo_pago_id).map((x) => ({ value: x.id, label: x.nombre })), s.metodo_pago_id)}
    ${campo('inicio', 'Fecha de inicio (AAAA-MM-DD)', s.fecha_inicio, 'type="date" required')}
    ${campo('precio', 'Me pagó (USDT)', String(s.precio_usdt), 'inputmode="decimal" required data-calc')}
    ${campo('costo', 'Me costó (USDT)', String(s.costo_usdt), 'inputmode="decimal" required data-calc')}
    ${campo('tasa', 'Tasa de esa venta (Bs por 1 USDT)', String(s.tasa_bs), 'inputmode="decimal" required data-calc')}
    <div class="resumen" id="resumen-venta" aria-live="polite"></div>
    <p class="error" id="error-form" role="alert"></p>
    <button class="btn primario" type="submit">Guardar cambios</button>
  </form>`;
}

// ----- Editar cliente -----
function vistaEditarCliente() {
  const c = porId(E.datos.clientes, E.params.cliente);
  if (!c) return `<h2>No encontrado</h2>`;
  const url = c.imagen_path ? E.datos.fotos[c.imagen_path] : '';
  return `
  <h2>Editar cliente</h2>
  <form data-form="editar-cliente" class="pila" novalidate>
    <div class="fila-foto">
      <img id="vista-foto" class="foto grande" alt="Imagen del cliente" ${url ? `src="${esc(url)}"` : 'hidden'}>
      <label class="btn secundario archivo">${url ? 'Cambiar imagen' : 'Agregar imagen'}
        <input type="file" name="foto" accept="image/*" data-accion="elegir-foto"></label>
    </div>
    ${url ? '<label class="check"><input type="checkbox" name="quitarFoto"> Quitar la imagen</label>' : ''}
    ${campo('nombre', 'Nombre y apellido', c.nombre, 'autocapitalize="words" required')}
    ${campo('telefono', 'Teléfono (WhatsApp)', c.telefono || '', 'type="tel" inputmode="tel"')}
    <p class="error" id="error-form" role="alert"></p>
    <button class="btn primario" type="submit">Guardar cambios</button>
  </form>`;
}

// ----- Caja -----
function historialMovimientos(lista, vacio) {
  return lista.length ? lista.map((r) => `
      <li class="item estatico"><span class="item-texto"><span class="item-nombre">${usdt(r.monto_usdt)}</span>
      <span class="item-sub">${fechaHora(r.creado_en)}${r.nota ? ' · ' + esc(r.nota) : ''}</span></span></li>`).join('')
    : `<li class="vacio">${vacio}</li>`;
}

function vistaCaja() {
  if (!E.datos) return '<p class="cargando">Cargando…</p>';
  const caja = E.datos.caja || {};
  const capital = Number(caja.capital_usdt) || 0;
  const usado = Number(caja.capital_usado_usdt) || 0;
  const capDisp = Number(caja.capital_disponible_usdt ?? capital) || 0;
  const disp = Number(caja.ganancia_disponible_usdt) || 0;
  const t = tasaActual();
  return `
  <h2>Caja</h2>
  <section class="tarjeta pila" aria-labelledby="t-capital">
    <div><p class="nota-clara" id="t-capital">Capital disponible</p>
    <p class="monto">${usdt(capDisp)}</p>
    ${t ? `<p class="nota-clara">${bs(capDisp * t)}</p>` : ''}</div>
    <dl class="datos">
      <div><dt>Capital total (lo que te han costado los servicios)</dt><dd>${usdt(capital)}</dd></div>
      <div><dt>Capital ya usado</dt><dd>${usdt(usado)}</dd></div>
    </dl>
    ${E.formCapital ? `
    <form data-form="capital" class="pila" novalidate>
      <h3>Usar capital</h3>
      ${campo('monto', 'Monto a usar (USDT)', '', 'inputmode="decimal" autocomplete="off" required data-calc')}
      <p class="nota-clara equiv-bs" aria-live="polite"></p>
      <button type="button" class="btn-chico" data-accion="retirar-todo" data-valor="${capDisp}">Poner todo (${usdt(capDisp)})</button>
      ${campo('nota', '¿En qué lo usaste? (opcional)', '', 'autocomplete="off" placeholder="Ej. compra de cuentas Netflix"')}
      <p class="error" id="error-capital" role="alert"></p>
      <button class="btn primario" type="submit">Guardar uso de capital</button>
      <button class="btn secundario" type="button" data-accion="mostrar-capital">Cancelar</button>
    </form>` : '<button class="btn primario" data-accion="mostrar-capital" aria-expanded="false">Usar capital</button>'}
  </section>
  <section class="tarjeta dorada pila">
    <div><p class="nota-dorada">Ganancia disponible</p>
    <p class="monto">${usdt(disp)}</p>
    ${t ? `<p class="nota-dorada">${bs(disp * t)}</p>` : ''}</div>
    <form data-form="retiro" class="pila" novalidate>
      <h3>Retirar ganancia</h3>
      ${campo('monto', 'Monto a retirar (USDT)', '', 'inputmode="decimal" autocomplete="off" required data-calc')}
      <p class="nota-dorada equiv-bs" aria-live="polite"></p>
      <button type="button" class="btn-chico" data-accion="retirar-todo" data-valor="${disp}">Poner todo (${usdt(disp)})</button>
      ${campo('nota', 'Nota (opcional)', '', 'autocomplete="off" placeholder="Ej. pago de alquiler"')}
      <p class="error" id="error-form" role="alert"></p>
      <button class="btn primario" type="submit">Retirar</button>
    </form>
  </section>
  <h3>Historial de uso de capital</h3>
  <ul class="lista" id="historial-capital">${historialMovimientos(E.datos.usosCapital || [], 'Aún no has usado capital.')}</ul>
  <h3>Historial de retiros</h3>
  <ul class="lista" id="historial-retiros">${historialMovimientos(E.datos.retiros, 'Aún no has hecho retiros.')}</ul>`;
}

// ----- Ajustes -----
function listaOpciones(tabla, titulo, singular, ejemplo) {
  const lista = tabla === 'servicios' ? E.datos.servicios : E.datos.metodos;
  const activos = lista.filter((x) => x.activo);
  const inactivos = lista.filter((x) => !x.activo);
  const fila = (o) => {
    if (E.editando && E.editando.tabla === tabla && E.editando.id === o.id) {
      return `<li class="opcion"><form data-form="renombrar" data-tabla="${tabla}" data-id="${o.id}" class="pila ancho">
        ${campo('nombre', `Nuevo nombre para ${esc(o.nombre)}`, o.nombre, 'required autocomplete="off"')}
        <div class="dos"><button class="btn primario" type="submit">Guardar</button>
        <button class="btn secundario" type="button" data-accion="cancelar-edicion">Cancelar</button></div></form></li>`;
    }
    return `<li class="opcion"><span class="opcion-nombre">${esc(o.nombre)}</span>
      ${o.activo
        ? `<button class="btn-chico" data-accion="editar-opcion" data-tabla="${tabla}" data-id="${o.id}" aria-label="Editar ${esc(o.nombre)}">Editar</button>
           <button class="btn-chico rojo" data-accion="quitar-opcion" data-tabla="${tabla}" data-id="${o.id}" aria-label="Quitar ${esc(o.nombre)}">Quitar</button>`
        : `<button class="btn-chico" data-accion="activar-opcion" data-tabla="${tabla}" data-id="${o.id}" aria-label="Volver a activar ${esc(o.nombre)}">Activar</button>`}
    </li>`;
  };
  return `
  <section class="pila" aria-labelledby="t-${tabla}">
    <h3 id="t-${tabla}">${titulo}</h3>
    <ul class="lista">${activos.length ? activos.map(fila).join('') : `<li class="vacio">No tienes ${titulo.toLowerCase()} todavía.</li>`}</ul>
    ${inactivos.length ? `<p class="nota">Desactivados (tienen ventas guardadas):</p><ul class="lista">${inactivos.map(fila).join('')}</ul>` : ''}
    <form data-form="agregar-opcion" data-tabla="${tabla}" class="pila" novalidate>
      ${campo('nombre', `Nuevo ${singular}`, '', `placeholder="Ej. ${ejemplo}" autocomplete="off" required`)}
      <button class="btn primario" type="submit">Agregar ${singular}</button>
    </form>
  </section>`;
}

function vistaAjustes() {
  if (!E.datos) return '<p class="cargando">Cargando…</p>';
  const aj = E.datos.ajustes || {};
  const perm = E.permisoNotif;
  return `
  <h2>Ajustes</h2>
  <section class="tarjeta pila" aria-labelledby="t-tasa">
    <h3 id="t-tasa">Tasa del dólar (USDT)</h3>
    <p class="texto-grande">${tasaActual() ? `1 USDT = <b>${fmt(tasaActual())} Bs</b>` : 'Sin tasa'}</p>
    <p class="nota-clara">${esc(E.tasa.nota)}</p>
    <button class="btn secundario" data-accion="tasa-binance">Leer tasa de Binance ahora</button>
    <form data-form="tasa-manual" class="pila" novalidate>
      ${campo('tasa', 'Mi tasa manual (Bs por 1 USDT)', aj.tasa_manual_bs ? String(aj.tasa_manual_bs) : '', 'inputmode="decimal" autocomplete="off"')}
      <label class="check"><input type="checkbox" name="usar" ${aj.usar_tasa_manual ? 'checked' : ''}> Usar siempre mi tasa manual (ignorar Binance)</label>
      <p class="nota">Si Binance falla, la app usa tu tasa manual automáticamente.</p>
      <p class="error" id="error-tasa" role="alert"></p>
      <button class="btn primario" type="submit">Guardar tasa</button>
    </form>
  </section>
  ${listaOpciones('servicios', 'Mis servicios', 'servicio', 'Netflix')}
  ${listaOpciones('metodos_pago', 'Mis métodos de pago', 'método de pago', 'Pago móvil')}
  <section class="tarjeta pila" aria-labelledby="t-notif">
    <h3 id="t-notif">Notificaciones</h3>
    <p>Te aviso 2 días antes de cada fecha de cobro, a las 9:00 a. m., aunque la app esté cerrada.</p>
    <p class="texto-grande">Permiso: <b>${perm === 'granted' ? 'activado' : perm === 'web' ? 'solo en el celular' : 'desactivado'}</b></p>
    ${perm !== 'granted' && perm !== 'web' ? '<button class="btn dorado" data-accion="pedir-permiso">Activar notificaciones</button>' : ''}
    ${E.notifResultado?.programadas !== undefined ? `<p class="nota-clara">Avisos programados: ${E.notifResultado.programadas}</p>` : ''}
    <button class="btn secundario" data-accion="probar-notif">Probar notificación</button>
  </section>
  <section class="tarjeta pila" aria-labelledby="t-cuenta">
    <h3 id="t-cuenta">Cuenta</h3>
    <p>Entraste como <b>${esc(E.usuario?.email || '')}</b></p>
    <p class="nota-clara">Núcleo Play, versión 1.1</p>
    <button class="btn peligro" data-accion="salir">Cerrar sesión</button>
  </section>`;
}

const VISTAS = {
  inicio: vistaInicio,
  nuevo: vistaNuevo,
  detalle: vistaDetalle,
  aviso: vistaAviso,
  entregar: vistaEntregar,
  renovado: vistaRenovado,
  'editar-venta': vistaEditarVenta,
  'editar-cliente': vistaEditarCliente,
  caja: vistaCaja,
  ajustes: vistaAjustes,
};

// ---------------- Acciones ----------------
async function abrirWhatsApp(tel, texto) {
  const url = enlaceWhatsApp(tel, texto);
  if (Capacitor.isNativePlatform()) {
    // Android abre WhatsApp directamente con este enlace.
    window.location.href = url;
  } else {
    window.open(url, '_blank', 'noopener');
  }
}

async function copiar(texto) {
  try {
    if (Capacitor.isNativePlatform()) await Clipboard.write({ string: texto });
    else await navigator.clipboard.writeText(texto);
    avisar('Mensaje copiado. Ya puedes pegarlo en WhatsApp.');
  } catch {
    avisar('No se pudo copiar el mensaje.', 'error');
  }
}

function confirmar(texto, si = 'Sí', no = 'No') {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialogo';
    dlg.setAttribute('aria-labelledby', 'dlg-t');
    dlg.innerHTML = `<p id="dlg-t" class="texto-grande" style="outline:none">${esc(texto)}</p>
      <div class="pila"><button class="btn primario" value="si">${esc(si)}</button>
      <button class="btn secundario" value="no">${esc(no)}</button></div>`;
    document.body.appendChild(dlg);
    const cerrar = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) cerrar(b.value === 'si'); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); cerrar(false); });
    dlg.showModal();
    const msj = dlg.querySelector('#dlg-t');
    msj.setAttribute('tabindex', '-1');
    msj.focus();
  });
}

function ocupado(boton, si) {
  if (!boton) return;
  boton.disabled = si;
  if (si) { boton.dataset.txt = boton.textContent; boton.textContent = 'Un momento…'; boton.setAttribute('aria-busy', 'true'); }
  else { if (boton.dataset.txt) boton.textContent = boton.dataset.txt; boton.removeAttribute('aria-busy'); }
}

async function hacerRenovacion(subId, boton) {
  const s = suscripcion(subId);
  if (!s) return;
  if (!tasaActual()) { avisar('No hay tasa del día. Escribe una tasa manual en Ajustes.', 'error'); return; }
  ocupado(boton, true);
  try {
    const nueva = await D.renovar(s, tasaActual());
    await recargar();
    avisar(`Renovado hasta el ${fechaLarga(nueva.fecha_vence)}.`);
    ir('renovado', { sub: nueva.id, anterior: s.id });
  } catch (e) {
    avisar(D.mensajeError(e), 'error');
    ocupado(boton, false);
  }
}

$app.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-ir], [data-accion]');
  if (!el || el.tagName === 'INPUT') return;
  const d = el.dataset;
  if (d.ir) {
    ev.preventDefault();
    const params = {};
    if (d.sub) params.sub = d.sub;
    if (d.cliente) params.cliente = d.cliente;
    ir(d.ir, params);
    return;
  }
  switch (d.accion) {
    case 'volver': volver(); break;
    case 'ver-clave': {
      const inp = el.parentElement.querySelector('input');
      const ver = inp.type === 'password';
      inp.type = ver ? 'text' : 'password';
      el.textContent = ver ? 'Ocultar' : 'Mostrar';
      el.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña');
      break;
    }
    case 'filtro':
      E.filtro = E.filtro === d.valor ? 'todos' : d.valor;
      dibujar();
      document.querySelector(`[data-accion="filtro"][data-valor="${d.valor}"]`)?.focus();
      avisar(E.filtro === 'todos' ? 'Mostrando todos los clientes' : `Mostrando: ${ESTADOS[E.filtro].txt}`);
      break;
    case 'actualizar':
      ocupado(el, true);
      await recargar();
      dibujar();
      avisar('Datos actualizados.');
      break;
    case 'renovar': await hacerRenovacion(d.sub, el); break;
    case 'deshacer': {
      if (!(await confirmar('¿Deshacer esta renovación? Se borra la venta nueva y la anterior vuelve a quedar pendiente.', 'Sí, deshacer', 'No'))) return;
      try {
        await D.deshacerRenovacion(d.sub, d.anterior);
        await recargar();
        avisar('Renovación deshecha.');
        E.pila = [];
        ir('detalle', { sub: d.anterior }, { reemplazar: true });
      } catch (e) { avisar(D.mensajeError(e), 'error'); }
      break;
    }
    case 'whatsapp':
    case 'copiar': {
      const s = suscripcion(d.sub);
      const texto = textoAviso(s);
      if (d.accion === 'copiar') await copiar(texto); else await abrirWhatsApp(s.cliente.telefono, texto);
      break;
    }
    case 'retirar-todo': {
      const f = el.closest('form');
      f.monto.value = String(Math.floor(Number(d.valor) * 100) / 100).replace('.', ',');
      actualizarResumenes();
      f.monto.focus();
      break;
    }
    case 'mostrar-capital':
      E.formCapital = !E.formCapital;
      dibujar();
      if (E.formCapital) document.querySelector('form[data-form="capital"] input')?.focus();
      else document.querySelector('[data-accion="mostrar-capital"]')?.focus();
      break;
    case 'eliminar-venta': {
      const s = suscripcion(d.sub);
      if (!s) return;
      const anterior = s.renovada ? null : D.ventaAnterior(s, E.datos.historial);
      const caja = E.datos.caja || {};
      const nuevaGan = (Number(caja.ganancia_disponible_usdt) || 0) - Number(s.ganancia_usdt);
      const nuevoCap = (Number(caja.capital_disponible_usdt) || 0) - Number(s.costo_usdt);
      let txt = `¿Eliminar la venta de ${s.servicio_nombre} de ${s.cliente_nombre} (${usdt(s.precio_usdt)})? No se puede deshacer.\n\n` +
        `La caja quedará así: capital disponible ${usdt(nuevoCap)}, ganancia disponible ${usdt(nuevaGan)}.`;
      if (anterior) txt += `\n\nComo era una renovación, la venta anterior (vence el ${fechaLarga(anterior.fecha_vence)}) vuelve a quedar pendiente.`;
      if (nuevaGan < 0 || nuevoCap < 0) txt += '\n\nAtención: ya retiraste o usaste parte de ese dinero, por eso la caja quedará en negativo.';
      if (!(await confirmar(txt, 'Sí, eliminar venta', 'No, cancelar'))) return;
      try {
        await D.eliminarVenta(s, E.datos.historial);
        await recargar();
        avisar('Venta eliminada. La caja se recalculó.');
        E.pila = [];
        if (anterior) ir('detalle', { sub: anterior.id }, { reemplazar: true });
        else ir('inicio', {}, { reemplazar: true });
      } catch (e) { avisar(D.mensajeError(e), 'error'); }
      break;
    }
    case 'eliminar-cliente': {
      const c = porId(E.datos.clientes, d.cliente);
      if (!c) return;
      const ventas = E.datos.historial.filter((h) => h.cliente_id === c.id);
      const costo = ventas.reduce((a, v) => a + Number(v.costo_usdt), 0);
      const gan = ventas.reduce((a, v) => a + Number(v.ganancia_usdt), 0);
      const caja = E.datos.caja || {};
      const nuevaGan = (Number(caja.ganancia_disponible_usdt) || 0) - gan;
      const nuevoCap = (Number(caja.capital_disponible_usdt) || 0) - costo;
      let txt = `¿Eliminar a ${c.nombre} y sus ${ventas.length} ${ventas.length === 1 ? 'venta' : 'ventas'}? No se puede deshacer.\n\n` +
        `La caja quedará así: capital disponible ${usdt(nuevoCap)}, ganancia disponible ${usdt(nuevaGan)}.`;
      if (nuevaGan < 0 || nuevoCap < 0) txt += '\n\nAtención: ya retiraste o usaste parte de ese dinero, por eso la caja quedará en negativo.';
      if (!(await confirmar(txt, 'Sí, eliminar cliente', 'No, cancelar'))) return;
      try {
        await D.eliminarCliente(c);
        await recargar();
        avisar(`${c.nombre} fue eliminado. La caja se recalculó.`);
        E.pila = [];
        ir('inicio', {}, { reemplazar: true });
      } catch (e) { avisar(D.mensajeError(e), 'error'); }
      break;
    }
    case 'editar-opcion':
      E.editando = { tabla: d.tabla, id: d.id };
      dibujar();
      document.querySelector('form[data-form="renombrar"] input')?.focus();
      break;
    case 'cancelar-edicion': E.editando = null; dibujar(); break;
    case 'quitar-opcion': {
      const lista = d.tabla === 'servicios' ? E.datos.servicios : E.datos.metodos;
      const o = porId(lista, d.id);
      if (!(await confirmar(`¿Quitar "${o?.nombre}"? Si ya tiene ventas, solo se desactiva para no perder el historial.`, 'Sí, quitar', 'No'))) return;
      try {
        const r = await D.quitarOpcion(d.tabla, d.id);
        await recargar();
        dibujar();
        avisar(r === 'borrado' ? `"${o?.nombre}" se borró.` : `"${o?.nombre}" tiene ventas: se desactivó (no se borró).`);
      } catch (e) { avisar(D.mensajeError(e), 'error'); }
      break;
    }
    case 'activar-opcion':
      try { await D.activarOpcion(d.tabla, d.id, true); await recargar(); dibujar(); avisar('Activado de nuevo.'); } catch (e) { avisar(D.mensajeError(e), 'error'); }
      break;
    case 'tasa-binance':
      ocupado(el, true);
      await calcularTasa({ forzarBinance: true });
      dibujar();
      avisar(E.tasa.fuente === 'binance' ? `Tasa de Binance: ${fmt(E.tasa.valor)} Bs` : E.tasa.nota, E.tasa.fuente === 'binance' ? 'ok' : 'error');
      break;
    case 'pedir-permiso':
      E.permisoNotif = await prepararNotificaciones(abrirDesdeNotificacion);
      if (E.permisoNotif === 'granted') E.notifResultado = await sincronizarNotificaciones(actuales());
      dibujar();
      avisar(E.permisoNotif === 'granted' ? 'Notificaciones activadas.' : 'Debes permitir las notificaciones en los ajustes del teléfono: Ajustes, Aplicaciones, Núcleo Play, Notificaciones.', E.permisoNotif === 'granted' ? 'ok' : 'error');
      break;
    case 'probar-notif':
      if (await notificacionDePrueba()) avisar('En 5 segundos te llegará una notificación de prueba.');
      else avisar('Las notificaciones solo funcionan en la app del celular.', 'error');
      break;
    case 'salir':
      if (!(await confirmar('¿Cerrar sesión?', 'Sí, salir', 'No'))) return;
      await D.salir();
      E.usuario = null; E.datos = null; E.pila = [];
      E.pantalla = 'login'; dibujar(true);
      break;
    default: break;
  }
});

$app.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.dataset.accion === 'buscar') {
    E.busqueda = t.value;
    const ul = document.getElementById('lista-clientes');
    if (ul) ul.innerHTML = listaInicio(actuales());
    return;
  }
  if (t.hasAttribute('data-calc')) actualizarResumenes();
});

$app.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.dataset.accion === 'elegir-foto') {
    const f = t.files && t.files[0];
    const img = document.getElementById('vista-foto');
    if (f && img) { img.src = URL.createObjectURL(f); img.hidden = false; avisar('Imagen elegida.'); }
  }
});

$app.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const tipo = f.dataset.form;
  const boton = ev.submitter || f.querySelector('button[type="submit"]');
  const error = f.querySelector('.error');
  const fallo = (msg) => { if (error) error.textContent = msg; avisar(msg, 'error'); };
  if (error) error.textContent = '';

  try {
    if (tipo === 'login') {
      const correo = f.correo.value.trim();
      const clave = f.clave.value;
      if (!correo || !clave) return fallo('Escribe tu correo y tu contraseña.');
      ocupado(boton, true);
      try {
        const r = await D.entrar(correo, clave);
        E.usuario = r.user;
        await arrancarSesion();
      } catch (e) { ocupado(boton, false); fallo(D.mensajeError(e)); }
      return;
    }

    if (tipo === 'nuevo') {
      const clienteId = E.params.cliente;
      const { venta, error: err } = leerVenta(f);
      if (!clienteId && !f.nombre.value.trim()) { f.nombre.focus(); return fallo('Escribe el nombre y apellido del cliente.'); }
      if (err) return fallo(err);
      ocupado(boton, true);
      try {
        const s = await D.crearVenta({
          userId: E.usuario.id, clienteId,
          nuevoCliente: clienteId ? null : { nombre: f.nombre.value, telefono: f.telefono.value, archivo: f.foto.files[0] || null },
          venta,
        });
        await recargar();
        avisar('Cliente guardado. Ahora puedes entregarle los datos.');
        E.pila = [];
        ir('entregar', { sub: s.id }, { reemplazar: true });
      } catch (e) { ocupado(boton, false); fallo(D.mensajeError(e)); }
      return;
    }

    if (tipo === 'editar-venta') {
      const { venta, error: err } = leerVenta(f);
      if (err) return fallo(err);
      const inicio = f.inicio.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio)) return fallo('Escribe una fecha de inicio válida.');
      ocupado(boton, true);
      try {
        await D.editarVenta(E.params.sub, { ...venta, fecha_inicio: inicio });
        await recargar();
        avisar('Venta corregida.');
        volver();
      } catch (e) { ocupado(boton, false); fallo(D.mensajeError(e)); }
      return;
    }

    if (tipo === 'editar-cliente') {
      const c = porId(E.datos.clientes, E.params.cliente);
      if (!f.nombre.value.trim()) return fallo('El nombre no puede quedar vacío.');
      ocupado(boton, true);
      try {
        await D.editarCliente({
          userId: E.usuario.id, cliente: c, nombre: f.nombre.value, telefono: f.telefono.value,
          archivo: f.foto.files[0] || null, quitarFoto: f.quitarFoto?.checked,
        });
        await recargar();
        avisar('Cliente actualizado.');
        volver();
      } catch (e) { ocupado(boton, false); fallo(D.mensajeError(e)); }
      return;
    }

    if (tipo === 'entregar') {
      const s = suscripcion(E.params.sub);
      const texto = textoEntrega(f);
      const envio = boton?.dataset.envio || 'solo';
      ocupado(boton, true);
      try {
        await D.guardarDatosAcceso(s.id, {
          correo: f.correo.value, contrasena: f.contrasena.value, perfil: f.perfil.value, pin: f.pin.value,
        });
        await recargar();
        ocupado(boton, false);
        if (envio === 'whatsapp') { avisar('Datos guardados. Abriendo WhatsApp…'); await abrirWhatsApp(s.cliente.telefono, texto); }
        else if (envio === 'copiar') await copiar(texto);
        else avisar('Datos guardados.');
      } catch (e) { ocupado(boton, false); fallo(D.mensajeError(e)); }
      return;
    }

    if (tipo === 'retiro') {
      const monto = aNumero(f.monto.value);
      const disp = Number(E.datos.caja?.ganancia_disponible_usdt) || 0;
      if (!Number.isFinite(monto) || monto <= 0) return fallo('Escribe cuánto quieres retirar, en USDT.');
      if (monto > disp + 1e-9) return fallo(`No puedes retirar más de lo disponible. Disponible: ${usdt(disp)}.`);
      if (!(await confirmar(`¿Retirar ${usdt(monto)} de la ganancia?`, 'Sí, retirar', 'No'))) return;
      ocupado(boton, true);
      try {
        await D.retirar(monto, f.nota.value);
        await recargar();
        dibujar();
        avisar(`Retiro de ${usdt(monto)} guardado.`);
        document.querySelector('main h2')?.focus();
      } catch (e) { ocupado(boton, false); fallo(D.mensajeError(e)); }
      return;
    }

    if (tipo === 'capital') {
      const monto = aNumero(f.monto.value);
      const disp = Number(E.datos.caja?.capital_disponible_usdt) || 0;
      const errC = document.getElementById('error-capital');
      const fallaC = (msg) => { errC.textContent = msg; avisar(msg, 'error'); };
      errC.textContent = '';
      if (!Number.isFinite(monto) || monto <= 0) return fallaC('Escribe cuánto capital usaste, en USDT.');
      if (monto > disp + 1e-9) return fallaC(`No puedes usar más capital del disponible. Disponible: ${usdt(disp)}.`);
      if (!(await confirmar(`¿Registrar que usaste ${usdt(monto)} del capital?`, 'Sí, registrar', 'No'))) return;
      ocupado(boton, true);
      try {
        await D.usarCapital(monto, f.nota.value);
        E.formCapital = false;
        await recargar();
        dibujar();
        avisar(`Uso de capital de ${usdt(monto)} guardado.`);
        document.querySelector('main h2')?.focus();
      } catch (e) { ocupado(boton, false); fallaC(D.mensajeError(e)); }
      return;
    }

    if (tipo === 'tasa-manual') {
      const v = f.tasa.value.trim() ? aNumero(f.tasa.value) : null;
      const usar = f.usar.checked;
      const errT = document.getElementById('error-tasa');
      if (v !== null && (!Number.isFinite(v) || v <= 0)) { errT.textContent = 'La tasa debe ser un número mayor que cero.'; return; }
      if (usar && !v) { errT.textContent = 'Escribe tu tasa manual para poder usarla siempre.'; return; }
      ocupado(boton, true);
      try {
        E.datos.ajustes = await D.guardarAjustes(E.usuario.id, { tasa_manual_bs: v, usar_tasa_manual: usar });
        await calcularTasa();
        dibujar();
        avisar(`Tasa guardada. Ahora se usa: ${fmt(E.tasa.valor)} Bs por USDT.`);
      } catch (e) { ocupado(boton, false); errT.textContent = D.mensajeError(e); }
      return;
    }

    if (tipo === 'agregar-opcion') {
      const nombre = f.nombre.value.trim();
      if (!nombre) return fallo('Escribe el nombre.');
      ocupado(boton, true);
      try {
        await D.agregarOpcion(f.dataset.tabla, nombre);
        await recargar();
        dibujar();
        avisar(`"${nombre}" agregado.`);
        document.querySelector(`form[data-form="agregar-opcion"][data-tabla="${f.dataset.tabla}"] input`)?.focus();
      } catch (e) { ocupado(boton, false); fallo(D.mensajeError(e)); }
      return;
    }

    if (tipo === 'renombrar') {
      const nombre = f.nombre.value.trim();
      if (!nombre) return fallo('El nombre no puede quedar vacío.');
      ocupado(boton, true);
      try {
        await D.renombrarOpcion(f.dataset.tabla, f.dataset.id, nombre);
        E.editando = null;
        await recargar();
        dibujar();
        avisar('Nombre cambiado.');
      } catch (e) { ocupado(boton, false); fallo(D.mensajeError(e)); }
    }
  } catch (e) {
    fallo(D.mensajeError(e));
  }
});

// ---------------- Arranque ----------------
function abrirDesdeNotificacion(subId) {
  if (!E.usuario) return;
  E.pila = [];
  ir('aviso', { sub: subId });
}

async function arrancarSesion() {
  E.pantalla = 'cargando'; dibujar();
  await recargar();
  E.pantalla = 'inicio'; E.pila = [];
  dibujar(true);
  E.permisoNotif = await prepararNotificaciones(abrirDesdeNotificacion);
  if (E.permisoNotif === 'granted') E.notifResultado = await sincronizarNotificaciones(actuales());
}

async function iniciar() {
  dibujar();
  E.usuario = await D.usuarioActual();
  if (!E.usuario) { E.pantalla = 'login'; dibujar(true); return; }
  await arrancarSesion();
}

D.sb.auth.onAuthStateChange((evento) => {
  if (evento === 'SIGNED_OUT' && E.pantalla !== 'login') {
    E.usuario = null; E.datos = null; E.pantalla = 'login'; dibujar(true);
  }
});

if (Capacitor.isNativePlatform()) {
  App.addListener('backButton', () => {
    if (document.querySelector('dialog[open]')) return;
    if (!volver()) App.exitApp();
  });
  App.addListener('resume', async () => {
    if (!E.usuario) return;
    await recargar({ silencioso: true });
    if (!document.activeElement || document.activeElement === document.body || !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) dibujar();
  });
}

// Sincroniza cada 2 minutos mientras está abierta (si no estás escribiendo).
setInterval(async () => {
  if (!E.usuario || document.hidden) return;
  await recargar({ silencioso: true });
  const enFormulario = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (!enFormulario && !document.querySelector('dialog[open]') && !document.querySelector('form[data-form]:not([data-form="agregar-opcion"])')) dibujar();
}, 120000);

window.__np = { E, telefonoWhatsApp, hoyCaracas, sumarDias }; // para pruebas
iniciar();
