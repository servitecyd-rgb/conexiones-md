/* Prueba gratis de 15 días y activación.
   La prueba arranca al crear el taller. Al vencer se puede ver y exportar, pero no crear ni editar.
   El servidor manda: cuando hay internet su hora y su estado reemplazan a los del teléfono.
   Sin internet, el teléfono usa la hora más alta que ha visto, así atrasar el reloj no sirve. */
'use strict';
const SALES_WA = '573242740776'; // WhatsApp de Mi Taller para comprar el código
let lic = null;                   // { id:'lic', shop, ends, active, seen, checked }

const saveLic = () => DB.putRaw('kv', lic);
const licState = () => Calc.license(lic, Date.now());
const blocked = () => licState().state === 'vencida';
const trialStart = () => lic ? lic.ends - Calc.TRIAL_DAYS * 864e5 : Date.now();

async function startTrial() {
  if (lic) return;
  const t = Date.now();
  lic = { id: 'lic', shop: uid(), ends: t + Calc.TRIAL_DAYS * 864e5, active: false, seen: t, checked: 0 };
  await saveLic();
  checkLicense();
}
// La hora solo avanza
async function touchLic() {
  if (lic && Date.now() > (lic.seen || 0)) { lic.seen = Date.now(); await saveLic(); }
}
/* Lo que dice el servidor. Devuelve true si cambió el estado (para volver a pintar). */
async function applyLicense(l) {
  if (!l) return false;
  const before = licState().state;
  lic = { ...(lic || { id: 'lic' }), shop: l.shop, ends: l.ends, active: !!l.activated, seen: l.now, checked: Date.now() };
  await saveLic();
  return before !== licState().state;
}
/* Sin nube se pregunta directo; con nube la respuesta llega en cada sincronización */
async function checkLicense() {
  if (!lic || connected()) return;
  try {
    const r = await rpc('tm_license', { p_shop: lic.shop, p_started: trialStart() });
    if (r.ok && await applyLicense(r.license) && me) render();
  } catch (e) { /* sin internet: se usa lo guardado */ }
}

const buyLink = () => `https://wa.me/${SALES_WA}?text=${encodeURIComponent(`Hola, quiero activar Mi Taller para ${S.cfg.name}. Número del taller: ${lic ? lic.shop : ''}`)}`;
const daysText = d => d === 1 ? 'Hoy es el último día' : `Te quedan ${d} días`;

function licenseSheet() {
  const st = licState();
  if (st.state === 'activa') return sheet('Licencia', h`<p>Tu app está activada. Gracias por usar Mi Taller.</p>`, null, '');
  const intro = st.state === 'vencida'
    ? h`<p><b>Terminó la prueba gratis.</b> Tus datos siguen guardados: puedes verlos, compartir recibos y guardar respaldos. Para volver a anotar, activa la app.</p>`
    : h`<p>${daysText(st.days)} de prueba gratis. Cuando quieras, activa la app con tu código.</p>`;
  if (!isAdmin()) return sheet('Activar la app', h`${intro}<p class="hint">Pídele al administrador del taller que la active.</p>`, null, '');
  sheet('Activar la app', h`${intro}
    ${field('Código de activación', 'code', '', 'autocomplete="off" autocapitalize="characters" placeholder="MT-XXXX-XXXX-XXXX"')}
    <p class="hint">Necesitas internet. Cada código sirve para un solo taller.</p>
    <a class="btn wide" href="${buyLink()}" target="_blank" rel="noopener">${icon('chat')} Comprar un código por WhatsApp</a>`,
    async (d, f) => {
      if (!Calc.validCode(d.code)) return fail(f, 'Revisa el código: son 12 letras y números, como MT-ABCD-2345-WXYZ.');
      let r;
      try {
        if (!connected()) await rpc('tm_license', { p_shop: lic.shop, p_started: trialStart() }); // por si nunca tuvo internet
        r = await rpc('tm_activate', { p_shop: lic.shop, p_code: d.code });
      } catch (e) { return fail(f, 'No hay conexión. Conéctate a internet e intenta de nuevo.'); }
      if (!r.ok) return fail(f, { codigo: 'Ese código no existe. Revisa que esté bien escrito.', usado: 'Ese código ya se usó en otro taller.' }[r.error] || 'No se pudo activar.');
      await applyLicense(r.license);
      await record('Activó la app');
      render(); toast('¡Listo, la app está activada!');
      if (connected()) setTimeout(syncNow, 50); // sube lo que estaba esperando
    }, 'Activar');
}

/* Aviso arriba de la pantalla: en Inicio siempre; en las demás, los últimos 3 días o si ya venció */
function licBanner(route) {
  if (!lic) return '';
  const st = licState();
  if (st.state === 'activa') return '';
  if (st.state === 'vencida') return h`<button class="alert vencida" data-act="license"><b>Terminó la prueba gratis.</b> Puedes ver y exportar tus datos. Para seguir anotando, <u>activa la app</u>.</button>`;
  if (route !== 'inicio' && st.days > 3) return '';
  return h`<button class="alert trial ${st.days <= 3 ? 'soon' : ''}" data-act="license">${daysText(st.days)} de prueba gratis. <u>Activar</u></button>`;
}
function licSettings() {
  const st = licState();
  const text = st.state === 'activa' ? 'Activada' : st.state === 'vencida' ? 'La prueba gratis terminó' : daysText(st.days) + ' de prueba gratis';
  return h`<h3>Licencia</h3><button class="box" data-act="license">${text}<small>${st.state === 'activa' ? 'Gracias por usar Mi Taller' : 'Toca para activar con tu código'}${lic ? '. Número del taller: ' + lic.shop : ''}</small></button>`;
}
const blockedView = what => h`<div class="empty"><p>La prueba gratis terminó, así que no se puede ${what}. Todo lo anotado sigue aquí para verlo y exportarlo.</p><button class="btn primary" data-act="license">Activar la app</button></div>`;

/* Lo que se puede hacer con la prueba vencida: ver, compartir y exportar */
const READ_ONLY_OK = new Set(['receipt', 'wa', 'backup', 'csv', 'logout', 'theme', 'install', 'syncnow', 'connect', 'pin', 'license', 'rate', 'payhint']);
function guard(act) {
  if (!blocked() || READ_ONLY_OK.has(act)) return true;
  licenseSheet();
  return false;
}
