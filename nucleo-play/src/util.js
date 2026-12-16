// Utilidades: fechas en hora de Venezuela, formatos, teléfonos y mensajes.

export const ZONA = 'America/Caracas';

/** Fecha de hoy en Venezuela, como 'AAAA-MM-DD'. */
export function hoyCaracas(ahora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(ahora);
}

/** Suma días a una fecha 'AAAA-MM-DD' (sin problemas de zona horaria). */
export function sumarDias(fecha, dias) {
  const [a, m, d] = fecha.split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1, d + dias));
  return t.toISOString().slice(0, 10);
}

/** Días entre dos fechas 'AAAA-MM-DD' (b - a). */
export function diasEntre(a, b) {
  const [a1, m1, d1] = a.split('-').map(Number);
  const [a2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000);
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** '2026-12-18' → '18 de diciembre' */
export function fechaLarga(fecha) {
  if (!fecha) return '';
  const [, m, d] = fecha.split('-').map(Number);
  return `${d} de ${MESES[m - 1]}`;
}

/** '2026-12-18' → '18 de diciembre de 2026' */
export function fechaConAnio(fecha) {
  if (!fecha) return '';
  return `${fechaLarga(fecha)} de ${fecha.slice(0, 4)}`;
}

/** Fecha y hora de un timestamp, en hora de Venezuela. */
export function fechaHora(ts) {
  return new Intl.DateTimeFormat('es-VE', {
    timeZone: ZONA, day: 'numeric', month: 'long', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  }).format(new Date(ts));
}

/** Momento exacto (Date) de una hora local de Venezuela (UTC-4, sin horario de verano). */
export function momentoCaracas(fecha, hora = 9) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d, hora + 4, 0, 0));
}

/** Convierte texto escrito por la persona ("3,5" o "3.5") en número. */
export function aNumero(v) {
  if (v === null || v === undefined) return NaN;
  let s = String(v).trim().replace(/\s/g, '');
  if (!s) return NaN;
  // "1.234,56" → "1234.56"; "3,5" → "3.5"
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  if (!/^-?\d*\.?\d+$/.test(s)) return NaN;
  return Number(s);
}

export function fmt(n, dec = 2) {
  const x = Number(n) || 0;
  return x.toLocaleString('es-VE', { minimumFractionDigits: 0, maximumFractionDigits: dec });
}

export const usdt = (n) => `${fmt(n)} USDT`;
export const bs = (n) => `${fmt(n)} Bs`;

/** Escapa texto para meterlo en HTML sin riesgo. */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/** Teléfono venezolano a formato internacional para WhatsApp (solo dígitos). */
export function telefonoWhatsApp(tel) {
  let d = String(tel || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('58')) return d;
  if (d.length === 11 && d.startsWith('0')) return '58' + d.slice(1); // 04141234567
  if (d.length === 10 && d.startsWith('4')) return '58' + d;          // 4141234567
  return d; // otro país: se usa tal cual
}

export function enlaceWhatsApp(tel, texto) {
  const numero = telefonoWhatsApp(tel);
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

export const primerNombre = (nombre) => String(nombre || '').trim().split(/\s+/)[0] || '';

/** Cuándo vence, dicho en palabras. */
export function cuandoVence(fechaVence, hoy = hoyCaracas()) {
  const d = diasEntre(hoy, fechaVence);
  if (d > 1) return `en ${d} días`;
  if (d === 1) return 'mañana';
  if (d === 0) return 'hoy';
  if (d === -1) return 'ayer';
  return `hace ${-d} días`;
}

export function mensajeAviso({ nombre, servicio, fechaVence, precio, tasa, hoy = hoyCaracas() }) {
  const d = diasEntre(hoy, fechaVence);
  let cuando;
  if (d >= 0) cuando = `${cuandoVence(fechaVence, hoy)} (${fechaLarga(fechaVence)}) se vence`;
  else cuando = `el ${fechaLarga(fechaVence)} se venció`;
  let txt = `✨ *Núcleo Play* ✨\n\nHola ${primerNombre(nombre)} 👋\n` +
    `Te avisamos que ${cuando} tu servicio de *${servicio}*.\n\n` +
    `¿Deseas continuar? Avísanos con anterioridad para renovarlo o darte los datos nuevos.`;
  if (precio > 0) {
    txt += `\n\n💰 Renovación: ${usdt(precio)}`;
    if (tasa > 0) txt += ` (${bs(precio * tasa)})`;
  }
  txt += `\n\n¡Gracias por preferirnos! 💜`;
  return txt;
}

export function mensajeDatos({ servicio, correo, contrasena, perfil, pin, fechaVence }) {
  let txt = `✨ *Núcleo Play* ✨\n\n¡Tu servicio de *${servicio}* está listo! 🎉\n` +
    `Estos son los datos para iniciar sesión:\n\n`;
  if (correo) txt += `📧 Correo: ${correo}\n`;
  if (contrasena) txt += `🔑 Contraseña: ${contrasena}\n`;
  if (perfil) txt += `👤 Perfil: ${perfil}\n`;
  if (pin) txt += `🔒 PIN: ${pin}\n`;
  if (fechaVence) txt += `📅 Vence: ${fechaConAnio(fechaVence)}\n`;
  txt += `\nPor favor no cambies los datos de la cuenta.\n¡Disfrútalo y gracias por preferirnos! 💜`;
  return txt;
}

/** Número entero estable (para el id de la notificación) a partir de un uuid. */
export function idNumerico(uuid) {
  let h = 0;
  for (let i = 0; i < uuid.length; i++) h = (Math.imul(31, h) + uuid.charCodeAt(i)) | 0;
  return Math.abs(h % 2000000000) + 1;
}
