/* Prueba gratis de 15 días y licencia (mensual o anual).
   Al crear el taller se registra en el servidor con su WhatsApp (por eso pide internet esa vez); un mismo número
   no abre otra prueba. Al vencer se puede ver y exportar, pero no crear ni editar.
   El servidor manda: cuando hay internet su hora y su estado reemplazan a los del teléfono.
   Sin internet, el teléfono usa la hora más alta que ha visto, así atrasar el reloj no sirve. */
'use strict';
const SALES_WA = '573242740776'; // WhatsApp de Mi Taller para comprar códigos
const PLANS = [{ days: 30, name: 'Mensual', price: '10 US$ al mes' }, { days: 365, name: 'Anual', price: '70 US$ al año', note: 'ahorras 50 US$' }];
let lic = null; // { id:'lic', shop, email, ends, paid, trial, lifetime, tries, seen, checked }

const saveLic = () => DB.putRaw('kv', lic);
const licState = () => Calc.license(lic, Date.now());
const blocked = () => licState().state === 'vencida';
const registered = () => !!(lic && lic.ends);

/* Crear el taller: se registra en el servidor con su cuenta (correo y contraseña). Lanza error si no hay internet. */
async function registerShop(phone, name, email, pass) {
  if (!lic) { lic = { id: 'lic', shop: uid() }; await saveLic(); } // el mismo número de taller si hay que reintentar
  const r = await rpc('tm_register', { p_shop: lic.shop, p_phone: phone, p_name: name, ...(email ? { p_email: email, p_pass: pass } : {}) });
  if (r.ok) { if (r.email) lic.email = r.email; await applyLicense(r.license); }
  return r;
}
const validEmail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim());
const passLink = () => `https://wa.me/${SALES_WA}?text=${encodeURIComponent(`Hola, olvidé la contraseña de Mi Taller.${lic && lic.email ? ' Correo: ' + lic.email : ''}`)}`;
/* Cambiar la contraseña de la cuenta del taller (Ajustes) */
function accountSheet() {
  sheet('Tu cuenta', h`<p>Con <b>${lic.email}</b> y tu contraseña entras a este taller desde otro teléfono: en la bienvenida toca <b>Ya tengo cuenta</b>.</p>
    ${field('Contraseña actual', 'old', '', 'type="password" autocomplete="current-password"')}
    ${field('Contraseña nueva (mínimo 6)', 'pass', '', 'type="password" autocomplete="new-password"')}
    <p class="hint">Necesitas internet. ¿La olvidaste? <a href="${passLink()}" target="_blank" rel="noopener">Escríbenos por WhatsApp</a>.</p>`,
    async (d, f) => {
      if (!d.old || d.pass.length < 6) return fail(f, 'Escribe tu contraseña actual y una nueva de mínimo 6 letras o números.');
      let r;
      try { r = await rpc('tm_change_pass', { p_email: lic.email, p_old: d.old, p_new: d.pass }); } catch (e) { return fail(f, 'No hay conexión. Conéctate a internet e intenta de nuevo.'); }
      if (!r.ok) return fail(f, { clave: 'La contraseña actual no es correcta.', bloqueado: 'Muchos intentos. Espera 15 minutos.', clave_nueva: 'La nueva necesita mínimo 6 letras o números.' }[r.error] || 'No se pudo cambiar.');
      await record('Cambió la contraseña de la cuenta'); toast('Contraseña cambiada');
    }, 'Cambiar contraseña');
}
// La hora solo avanza
async function touchLic() {
  if (lic && Date.now() > (lic.seen || 0)) { lic.seen = Date.now(); await saveLic(); }
}
/* Lo que dice el servidor. Devuelve true si cambió el estado (para volver a pintar). */
async function applyLicense(l) {
  if (!l) return false;
  const before = JSON.stringify(licState());
  lic = { ...(lic || { id: 'lic' }), shop: l.shop, ends: l.ends, paid: !!l.paid, trial: l.trial !== false, lifetime: !!l.lifetime, tries: l.tries, seen: l.now, checked: Date.now() };
  await saveLic();
  return before !== JSON.stringify(licState());
}
/* Sin nube se pregunta directo; con nube la respuesta llega en cada sincronización */
async function checkLicense() {
  if (connected() || !S.cfg.setupDone) return;
  try {
    const r = registered() ? await rpc('tm_license', { p_shop: lic.shop })
      : await registerShop(Calc.waPhone(S.cfg.phone), S.cfg.name); // taller creado antes de que existiera el registro
    if (r.ok && await applyLicense(r.license) && me && !$('#sheet').open) render();
  } catch (e) { /* sin internet: se usa lo guardado */ }
}

const buyLink = plan => `https://wa.me/${SALES_WA}?text=${encodeURIComponent(`Hola, quiero ${lic && lic.paid ? 'renovar' : 'activar'} Mi Taller, plan ${plan.name.toLowerCase()} (${plan.price}). Taller: ${S.cfg.name}. Número del taller: ${lic ? lic.shop : ''}`)}`;
const helpLink = () => `https://wa.me/${SALES_WA}?text=${encodeURIComponent(`Hola, se bloquearon los códigos de Mi Taller. Número del taller: ${lic ? lic.shop : ''}`)}`;
const daysText = d => d === 1 ? 'Hoy es el último día' : `Te quedan ${d} días`;
const endedText = () => !lic || lic.paid ? 'Tu licencia venció.' : lic.trial === false ? 'Este WhatsApp ya usó su prueba gratis.' : 'Terminó la prueba gratis.';
const RENEW_DAYS = 5; // avisar antes de que venza lo pagado

function licenseSheet() {
  const st = licState(), locked = lic && lic.tries === 0;
  const intro = st.state === 'vencida'
    ? h`<p><b>${endedText()}</b> Tus datos siguen guardados: puedes verlos, compartir recibos y guardar respaldos. Para volver a anotar, activa la app.</p>`
    : st.lifetime ? h`<p><b>Licencia de por vida.</b> No tienes que renovar.</p>`
    : st.state === 'activa' ? h`<p><b>Activa hasta el ${dt(lic.ends)}</b> (${st.days === 1 ? 'queda 1 día' : `quedan ${st.days} días`}). Si renuevas antes, los días nuevos se suman al final.</p>`
    : h`<p>${daysText(st.days)} de prueba gratis. Si activas ahora no pierdes esos días: se suman.</p>`;
  const plans = h`<div class="plans">${PLANS.map(p => h`<a class="plan" href="${buyLink(p)}" target="_blank" rel="noopener"><b>${p.name}</b><span>${p.price}</span>${p.note ? h`<small>${p.note}</small>` : ''}<em>${icon('chat')} Comprar</em></a>`)}</div>
    <p class="hint">Toca un plan para pedir tu código por WhatsApp. Cada código sirve para un solo taller.</p>`;
  const title = st.state === 'activa' ? 'Tu licencia' : 'Activar la app';
  if (st.lifetime) return sheet(title, intro, null, '');
  if (!isAdmin()) return sheet(title, h`${intro}<p class="hint">Pídele al administrador del taller que ${st.state === 'activa' ? 'la renueve' : 'la active'}.</p>`, null, '');
  if (locked) return sheet(title, h`${intro}<p class="alert vencida">Se bloquearon los códigos de este taller por 5 intentos fallidos.</p>
    <a class="btn primary wide" href="${helpLink()}" target="_blank" rel="noopener">${icon('chat')} Escríbenos para desbloquearlo</a>`, null, '');
  sheet(title, h`${intro}${plans}
    ${field(st.state === 'activa' ? 'Código para renovar' : 'Código de activación', 'code', '', 'autocomplete="off" autocapitalize="characters" placeholder="MT-XXXX-XXXX-XXXX"')}
    <p class="hint">Necesitas internet.${lic && lic.tries < 5 ? ` Te quedan ${lic.tries} intentos.` : ''}</p>`,
    async (d, f) => {
      if (!Calc.validCode(d.code)) return fail(f, 'Revisa el código: son 12 letras y números, como MT-ABCD-2345-WXYZ.');
      let r;
      try {
        if (!registered()) { const g = await registerShop(Calc.waPhone(S.cfg.phone), S.cfg.name); if (!g.ok) return fail(f, 'No se pudo registrar el taller. Revisa su WhatsApp en Ajustes.'); }
        r = await rpc('tm_activate', { p_shop: lic.shop, p_code: d.code });
      } catch (e) { return fail(f, 'No hay conexión. Conéctate a internet e intenta de nuevo.'); }
      if (r.license) await applyLicense(r.license);
      if (!r.ok) {
        if (r.error === 'bloqueado') { render(); setTimeout(licenseSheet, 0); return false; }
        const left = lic.tries === 1 ? 'Te queda 1 intento.' : `Te quedan ${lic.tries} intentos.`;
        return fail(f, { codigo: 'Ese código no existe. Revisa que esté bien escrito. ' + left, usado: 'Ese código ya lo usó otro taller. ' + left, repetido: 'Ese código ya está aplicado en tu taller.' }[r.error] || 'No se pudo activar.');
      }
      await record(`${st.state === 'activa' ? 'Renovó' : 'Activó'} la app: ${Calc.period(r.days)}`);
      render(); toast(`¡Listo! Activa hasta el ${dt(lic.ends)}`);
      if (connected()) setTimeout(syncNow, 50); // sube lo que estaba esperando
    }, st.state === 'activa' ? 'Renovar' : 'Activar');
}

/* Aviso arriba: la prueba en Inicio (y en todo lado los últimos 3 días); lo pagado, los últimos 5 días; vencida, siempre */
function licBanner(route) {
  if (!registered()) return '';
  const st = licState();
  if (st.state === 'vencida') return h`<button class="alert vencida" data-act="license"><b>${endedText()}</b> Puedes ver y exportar tus datos. Para seguir anotando, <u>activa la app</u>.</button>`;
  if (st.state === 'activa') return st.days <= RENEW_DAYS ? h`<button class="alert trial soon" data-act="license">Tu licencia vence en ${st.days === 1 ? '1 día' : st.days + ' días'}. <u>Renovar</u></button>` : '';
  if (route !== 'inicio' && st.days > 3) return '';
  return h`<button class="alert trial ${st.days <= 3 ? 'soon' : ''}" data-act="license">${daysText(st.days)} de prueba gratis. <u>Activar</u></button>`;
}
function licSettings() {
  const st = licState();
  if (st.lifetime) return h`<h3>Licencia</h3><button class="box" data-act="license">De por vida<small>No tienes que renovar. Número del taller: ${lic.shop}</small></button>${accountBox()}`;
  const text = st.state === 'activa' ? `Activa hasta el ${dt(lic.ends)}` : st.state === 'vencida' ? endedText() : daysText(st.days) + ' de prueba gratis';
  const sub = st.state === 'activa' ? `Plan pagado. Quedan ${st.days} días` : 'Mensual 10 US$, anual 70 US$. Toca para activar';
  return h`<h3>Licencia</h3><button class="box" data-act="license">${text}<small>${sub}${lic ? '. Número del taller: ' + lic.shop : ''}</small></button>${accountBox()}`;
}
const blockedView = what => h`<div class="empty"><p>${endedText()} No se puede ${what}, pero todo lo anotado sigue aquí para verlo y exportarlo.</p><button class="btn primary" data-act="license">Activar la app</button></div>`;

/* Lo que se puede hacer con la licencia vencida: ver, compartir y exportar */
const accountBox = () => lic && lic.email && isAdmin() ? h`<button class="box" data-act="account">Cuenta: ${lic.email}<small>Para entrar desde otro teléfono. Toca para cambiar la contraseña</small></button>` : '';
const READ_ONLY_OK = new Set(['account', 'receipt', 'wa', 'backup', 'csv', 'logout', 'theme', 'install', 'syncnow', 'connect', 'newcode', 'pin', 'license', 'rate', 'payhint']);
function guard(act) {
  if (!blocked() || READ_ONLY_OK.has(act)) return true;
  licenseSheet();
  return false;
}
