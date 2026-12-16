import assert from 'node:assert/strict';
import * as U from '../src/util.js';
// notificaciones.js importa plugins de Capacitor; en Node funcionan en modo "web".
const N = await import('../src/notificaciones.js');

let ok = 0; const t = (n, f) => { f(); ok++; console.log('✔', n); };

t('hoy en Caracas (a las 02:00 UTC del 17 aún es 16 en Venezuela)', () => {
  assert.equal(U.hoyCaracas(new Date('2026-12-17T02:00:00Z')), '2026-12-16');
  assert.equal(U.hoyCaracas(new Date('2026-12-17T04:00:00Z')), '2026-12-17');
});
t('sumar días y diferencia', () => {
  assert.equal(U.sumarDias('2026-12-16', 30), '2027-01-15');
  assert.equal(U.sumarDias('2027-02-27', 2), '2027-03-01');
  assert.equal(U.diasEntre('2026-12-16', '2026-12-18'), 2);
});
t('9:00 a.m. de Caracas = 13:00 UTC', () => {
  assert.equal(U.momentoCaracas('2026-12-16', 9).toISOString(), '2026-12-16T13:00:00.000Z');
});
t('números con coma o punto', () => {
  assert.equal(U.aNumero('3,5'), 3.5); assert.equal(U.aNumero('3.5'), 3.5);
  assert.equal(U.aNumero('1.234,56'), 1234.56); assert.ok(Number.isNaN(U.aNumero('abc')));
  assert.ok(Number.isNaN(U.aNumero('')));
});
t('teléfonos venezolanos a WhatsApp', () => {
  assert.equal(U.telefonoWhatsApp('0414-123.45.67'), '584141234567');
  assert.equal(U.telefonoWhatsApp('+58 412 1234567'), '584121234567');
  assert.equal(U.telefonoWhatsApp('4241234567'), '584241234567');
  assert.equal(U.enlaceWhatsApp('04141234567', 'Hola María'), 'https://wa.me/584141234567?text=Hola%20Mar%C3%ADa');
});
t('mensaje de aviso', () => {
  const m = U.mensajeAviso({ nombre: 'María Pérez', servicio: 'Netflix', fechaVence: '2026-12-18', precio: 3.5, tasa: 900, hoy: '2026-12-16' });
  assert.match(m, /Núcleo Play/); assert.match(m, /Hola María/);
  assert.match(m, /en 2 días \(18 de diciembre\) se vence tu servicio de \*Netflix\*/);
  assert.match(m, /¿Deseas continuar\? Avísanos con anterioridad para renovarlo o darte los datos nuevos\./);
  assert.match(m, /3,5 USDT \(3\.150 Bs\)/);
  console.log('\n' + m + '\n');
});
t('mensaje de datos', () => {
  const m = U.mensajeDatos({ servicio: 'Netflix', correo: 'a@b.com', contrasena: 'X1', perfil: 'María', pin: '1234', fechaVence: '2027-01-15' });
  assert.match(m, /¡Tu servicio de \*Netflix\* está listo!/); assert.match(m, /Estos son los datos para iniciar sesión/);
  assert.match(m, /PIN: 1234/);
  console.log('\n' + m + '\n');
});
t('planificar notificaciones', () => {
  const ahora = new Date('2026-12-16T15:00:00Z'); // 11:00 a.m. Caracas
  const subs = [
    { id: 'a', cliente_nombre: 'Ana', servicio_nombre: 'Netflix', fecha_vence: '2026-12-25' }, // futura → día 23 a las 9
    { id: 'b', cliente_nombre: 'Beto', servicio_nombre: 'Disney', fecha_vence: '2026-12-17' }, // ya por vencer → inmediata
    { id: 'c', cliente_nombre: 'Caro', servicio_nombre: 'HBO', fecha_vence: '2026-12-10' },   // vencida → nada
    { id: 'd', cliente_nombre: 'Dani', servicio_nombre: 'X', fecha_vence: '2026-12-30', renovada: true }, // renovada → nada
  ];
  const r = N.planificar(subs, ahora, new Set());
  assert.equal(r.programar.length, 2);
  assert.equal(r.programar[0].schedule.at.toISOString(), '2026-12-23T13:00:00.000Z');
  assert.match(r.programar[0].title, /Ana pasó a "por vencer"/);
  assert.deepEqual(r.avisadosNuevos, ['b']);
  const r2 = N.planificar(subs, ahora, new Set(['b']));
  assert.equal(r2.programar.length, 1, 'no repite el aviso inmediato');
});
console.log(`\n${ok} pruebas correctas`);
