// Notificaciones del celular: avisan cuando un cliente pasa a "por vencer"
// (2 días antes de la fecha de cobro, a las 9:00 a. m. hora de Venezuela).
// Quedan programadas en Android, así que llegan aunque la app esté cerrada
// y se vuelven a programar solas si el celular se reinicia.
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { hoyCaracas, momentoCaracas, sumarDias, fechaLarga, cuandoVence, idNumerico } from './util.js';

const CANAL = 'vencimientos';
const CLAVE_AVISADOS = 'np_avisados';
const nativo = () => Capacitor.isNativePlatform();

export async function prepararNotificaciones(alTocar) {
  if (!nativo()) return 'web';
  try {
    await LocalNotifications.createChannel({
      id: CANAL, name: 'Clientes por vencer',
      description: 'Aviso 2 días antes de la fecha de cobro', importance: 5, visibility: 1, vibration: true,
    });
    LocalNotifications.addListener('localNotificationActionPerformed', (accion) => {
      const id = accion?.notification?.extra?.suscripcion;
      if (id && alTocar) alTocar(id);
    });
    let p = await LocalNotifications.checkPermissions();
    if (p.display !== 'granted') p = await LocalNotifications.requestPermissions();
    return p.display;
  } catch (e) {
    console.warn('notificaciones', e);
    return 'error';
  }
}

export async function permisoNotificaciones() {
  if (!nativo()) return 'web';
  try { return (await LocalNotifications.checkPermissions()).display; } catch { return 'error'; }
}

function avisados() {
  try { return new Set(JSON.parse(localStorage.getItem(CLAVE_AVISADOS) || '[]')); } catch { return new Set(); }
}

/**
 * Calcula qué notificaciones hacen falta. Se exporta para poder probarla.
 * @returns {{programar: Array, avisadosNuevos: string[]}}
 */
export function planificar(suscripciones, ahora = new Date(), yaAvisados = new Set()) {
  const hoy = hoyCaracas(ahora);
  const programar = [];
  const avisadosNuevos = [];
  for (const s of suscripciones) {
    if (s.renovada || !s.fecha_vence) continue;
    const diaAviso = sumarDias(s.fecha_vence, -2);
    const momento = momentoCaracas(diaAviso, 9);
    const base = {
      id: idNumerico(s.id),
      title: `${s.cliente_nombre} pasó a "por vencer"`,
      channelId: CANAL,
      extra: { suscripcion: s.id },
      isExactNotification: false,
    };
    if (momento > ahora) {
      programar.push({
        ...base,
        body: `Su ${s.servicio_nombre} vence en 2 días (${fechaLarga(s.fecha_vence)}). Toca para avisarle por WhatsApp.`,
        schedule: { at: momento, allowWhileIdle: true },
      });
    } else if (s.fecha_vence >= hoy && !yaAvisados.has(s.id)) {
      // Ya está "por vencer" y aún no se había avisado en este celular: avisar ya.
      programar.push({
        ...base,
        body: `Su ${s.servicio_nombre} vence ${cuandoVence(s.fecha_vence, hoy)} (${fechaLarga(s.fecha_vence)}). Toca para avisarle por WhatsApp.`,
        schedule: { at: new Date(ahora.getTime() + 3000), allowWhileIdle: true },
      });
      avisadosNuevos.push(s.id);
    }
  }
  return { programar, avisadosNuevos };
}

/** Borra lo programado y vuelve a programar según los datos actuales. */
export async function sincronizarNotificaciones(suscripciones) {
  if (!nativo()) return { programadas: 0 };
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return { programadas: 0, sinPermiso: true };
    const pendientes = await LocalNotifications.getPending();
    if (pendientes.notifications.length) {
      await LocalNotifications.cancel({ notifications: pendientes.notifications.map((n) => ({ id: n.id })) });
    }
    const ya = avisados();
    const { programar, avisadosNuevos } = planificar(suscripciones, new Date(), ya);
    // Android limita cuántas alarmas puede tener una app: se programan las 60 más próximas.
    programar.sort((a, b) => a.schedule.at - b.schedule.at);
    const lote = programar.slice(0, 60);
    if (lote.length) await LocalNotifications.schedule({ notifications: lote });
    avisadosNuevos.forEach((id) => ya.add(id));
    localStorage.setItem(CLAVE_AVISADOS, JSON.stringify([...ya].slice(-500)));
    return { programadas: lote.length };
  } catch (e) {
    console.warn('programar notificaciones', e);
    return { programadas: 0, error: String(e?.message || e) };
  }
}

export async function notificacionDePrueba() {
  if (!nativo()) return false;
  await LocalNotifications.schedule({
    notifications: [{
      id: 999, title: 'Núcleo Play', body: 'Las notificaciones funcionan correctamente.',
      channelId: CANAL, isExactNotification: false,
      schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
    }],
  });
  return true;
}
