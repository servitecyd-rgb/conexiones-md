/* Prueba gratis de 15 días y licencia (mensual o anual).
   Al crear el taller se registra en el servidor con su WhatsApp (por eso pide internet esa vez); un mismo número
   no abre otra prueba. Al vencer se puede ver y exportar, pero no crear ni editar.
   El servidor manda: cuando hay internet su hora y su estado reemplazan a los del teléfono.
   Sin internet, el teléfono usa la hora más alta que ha visto, así atrasar el reloj no sirve. */
'use strict';
const SALES_WA = '573242740776'; // WhatsApp de Mi Taller para comprar códigos
const PLANS = [{ days: 30, name: 'Mensual', price: '10 US$ al mes' }, { days: 365, name: 'Anual', price: '70 US$ al año', note: 'ahorras 50 US$' }];
let lic = null; // { id:'lic', shop, email, ends, paid, trial, lifetime, tries, seen, checked, pay }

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
  checkPay();
  if (connected() || !S.cfg.setupDone) return;
  try {
    const r = registered() ? await rpc('tm_license', { p_shop: lic.shop })
      : await registerShop(Calc.waPhone(S.cfg.phone), S.cfg.name); // taller creado antes de que existiera el registro
    if (r.ok && await applyLicense(r.license) && me && !$('#sheet').open) render();
  } catch (e) { /* sin internet: se usa lo guardado */ }
}

/* ---- Pagar dentro de la app: datos de pago del dueño, comprobante, revisión ---- */
const PAY_STATUS_DAYS = 7; // un rechazo o aprobación se muestra esta cantidad de días
async function applyPay(p) {
  lic.pay = p ? { id: p.id, days: p.days, price: p.price, method: p.method, reference: p.reference, status: p.status, note: p.note, created: p.created, reviewed: p.reviewed, waUntil: Date.now() + (p.wait_ms || 0) } : null;
  await saveLic();
}
const payPending = () => !!(lic && lic.pay && lic.pay.status === 'pendiente');
// Pregunta cómo va el comprobante. Sin pendiente solo pregunta si force (al abrir la licencia).
async function checkPay(force) {
  if (!registered() || (!force && !payPending())) return false;
  try {
    const r = await rpc('tm_pay_status', { p_shop: lic.shop });
    if (!r.ok) return false;
    const was = lic.pay ? lic.pay.status : '', now = r.payment ? r.payment.status : '';
    const late = () => !!(lic.pay && lic.pay.waUntil <= Date.now()), wasLate = late();
    await applyPay(r.payment);
    const changed = await applyLicense(r.license);
    if (was === 'pendiente' && now === 'aprobado') { await record(`Pago aprobado: ${Calc.period(r.payment.days)}`); toast(`¡Pago aprobado! Activa hasta el ${dt(lic.ends)}`); if (connected()) setTimeout(syncNow, 50); }
    if (was === 'pendiente' && now === 'rechazado') toast('Tu comprobante fue rechazado. Mira el motivo en Licencia.');
    const moved = was !== now || changed || wasLate !== late();
    if (moved && me && !$('#sheet').open && !$('#intake')) render();
    return moved;
  } catch (e) { return false; }
}
// El comprobante se reduce en el teléfono antes de subirlo
async function shrinkProof(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1400 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  let q = 0.8, out = cv.toDataURL('image/jpeg', q);
  while (out.length > 1100000 && q > 0.3) { q -= 0.15; out = cv.toDataURL('image/jpeg', q); }
  return out;
}
const lateLink = () => {
  const p = lic.pay, plan = PLANS.find(x => x.days === p.days) || { name: Calc.period(p.days) };
  return `https://wa.me/${SALES_WA}?text=${encodeURIComponent(`Hola, envié el comprobante de pago de Mi Taller hace más de 1 hora y todavía no está validado. Taller: ${S.cfg.name}. Número del taller: ${lic.shop}. Plan: ${plan.name} (${p.price}). Pagué por: ${p.method || '—'}.${p.reference ? ' Referencia: ' + p.reference + '.' : ''}`)}`;
};
function payBox() {
  const p = lic && lic.pay;
  if (!p) return '';
  const plan = (PLANS.find(x => x.days === p.days) || { name: Calc.period(p.days) }).name.toLowerCase();
  if (p.status === 'pendiente') return h`<div class="paybox"><b>Comprobante enviado</b> el ${dtime(p.created)}: plan ${plan}, ${p.method || 'sin método'}.
    Lo estamos revisando; cuando se apruebe, la app se activa sola.
    ${Date.now() >= p.waUntil ? h`<a class="btn primary wide" href="${lateLink()}" target="_blank" rel="noopener">${icon('chat')} ¿Ya pasó 1 hora? Escríbenos por WhatsApp</a>`
      : h`<small>Si en 1 hora no está aprobado, aquí aparece un botón para escribirnos por WhatsApp.</small>`}</div>`;
  if (Date.now() - (p.reviewed || 0) > PAY_STATUS_DAYS * 864e5) return '';
  return p.status === 'rechazado'
    ? h`<div class="paybox bad"><b>Tu comprobante fue rechazado.</b> ${p.note || 'No se pudo confirmar el pago.'} Puedes enviar otro.</div>`
    : h`<div class="paybox good"><b>Pago aprobado</b>: plan ${plan}.</div>`;
}
async function buySheet(plan) {
  let info;
  try { info = await rpc('tm_pay_info', {}); } catch (e) { return toast('Necesitas internet para pagar.'); }
  if (!info.ok || !info.methods.length) return sheet('Pagar plan ' + plan.name.toLowerCase(), h`<p>Escríbenos y te decimos cómo pagar.</p><a class="btn primary wide" href="${buyLink(plan)}" target="_blank" rel="noopener">${icon('chat')} Pedir datos de pago por WhatsApp</a>`, null, '');
  const ms = info.methods;
  sheet('Pagar plan ' + plan.name.toLowerCase(), h`<p class="big">${plan.price}</p>
    <ol class="steps"><li>Paga por uno de estos medios.</li><li>Toma foto o captura del comprobante.</li><li>Súbela aquí. Cuando lo revisemos, la app se activa sola.</li></ol>
    ${ms.map((m, i) => h`<div class="paym"><b>${m.name}</b><p>${m.details}</p><button type="button" class="btn small" data-copy="${i}">Copiar</button></div>`)}
    ${select('¿Por cuál pagaste?', 'method', ms.map(m => [m.name, m.name]), ms[0].name)}
    ${field('Número de referencia (si tiene)', 'reference', '', 'autocomplete="off"')}
    <label class="btn wide">${icon('camera')} Subir comprobante<input type="file" name="proof" accept="image/*" hidden data-proof></label>
    <img class="proof" alt="Comprobante" hidden data-preview>`,
    async (d, f) => {
      const file = f.elements.proof.files[0];
      if (!file) return fail(f, 'Sube la foto o captura del comprobante.');
      let proof;
      try { proof = await shrinkProof(file); } catch (e) { return fail(f, 'No se pudo leer esa imagen. Prueba con otra.'); }
      let r;
      try { r = await rpc('tm_pay_submit', { p_shop: lic.shop, p_days: plan.days, p_price: plan.price, p_method: d.method, p_reference: d.reference.trim(), p_proof: proof }); }
      catch (e) { return fail(f, 'No hay conexión. Conéctate a internet e intenta de nuevo.'); }
      if (!r.ok) return fail(f, { pendiente: 'Ya tienes un comprobante en revisión.', foto: 'La imagen es muy pesada o no es una foto. Prueba con una captura.', ocupado: 'Enviaste muchos comprobantes hoy. Escríbenos por WhatsApp.' }[r.error] || 'No se pudo enviar.');
      await applyPay(r.payment); await record(`Envió comprobante de pago: plan ${plan.name.toLowerCase()} (${d.method})`);
      toast('Comprobante enviado. Te avisamos al aprobarlo'); setTimeout(licenseSheet, 0);
    }, 'Enviar comprobante', f => {
      f.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => {
        const t = ms[+b.dataset.copy].details;
        (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Copiado'), () => toast('Mantén presionado el texto para copiarlo'));
      });
      $('[data-proof]', f).onchange = e => {
        const file = e.target.files[0], img = $('[data-preview]', f);
        if (file) { img.src = URL.createObjectURL(file); img.hidden = false; }
      };
    });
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
  const pending = payPending();
  const plans = pending ? '' : h`<div class="plans">${PLANS.map(p => h`<button type="button" class="plan" data-pay="${p.days}"><b>${p.name}</b><span>${p.price}</span>${p.note ? h`<small>${p.note}</small>` : ''}<em>Pagar</em></button>`)}</div>
    <p class="hint">Toca un plan para ver nuestros datos de pago y subir tu comprobante.</p>`;
  const title = st.state === 'activa' ? 'Tu licencia' : 'Activar la app';
  if (st.lifetime) return sheet(title, intro, null, '');
  if (!isAdmin()) return sheet(title, h`${intro}<p class="hint">Pídele al administrador del taller que ${st.state === 'activa' ? 'la renueve' : 'la active'}.</p>`, null, '');
  if (locked) return sheet(title, h`${intro}${payBox()}${plans}<p class="alert vencida">Se bloquearon los códigos de este taller por 5 intentos fallidos.</p>
    <a class="btn wide" href="${helpLink()}" target="_blank" rel="noopener">${icon('chat')} Escríbenos para desbloquearlo</a>`, null, '', payReady);
  sheet(title, h`${intro}${payBox()}${plans}
    <h3>¿Tienes un código?</h3>
    ${field('Código de regalo o activación', 'code', '', 'autocomplete="off" autocapitalize="characters" placeholder="MT-XXXX-XXXX-XXXX"')}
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
    }, 'Usar código', f => {
      payReady(f);
    });
}
// Botones de plan y, al abrir, pregunta cómo va el comprobante (si cambió, vuelve a pintar la hoja)
function payReady(f) {
  f.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => buySheet(PLANS.find(p => p.days === +b.dataset.pay)));
  $('#sheet').dataset.k = 'lic';
  checkPay(true).then(moved => { if (moved && $('#sheet').open && $('#sheet').dataset.k === 'lic') licenseSheet(); });
}

/* ---- Eliminar la cuenta: borra el taller en el servidor (con la contraseña) y todo lo de este teléfono ---- */
const deleteLink = () => `https://wa.me/${SALES_WA}?text=${encodeURIComponent(`Hola, quiero que borren mi taller y mis datos de Mi Taller. Taller: ${S.cfg.name}. Número del taller: ${lic ? lic.shop : ''}`)}`;
async function wipeLocal() {
  await DB.replaceAll({});
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* nada */ }
  location.replace(location.pathname);
}
function deleteSheet() {
  if (!isAdmin()) return toast('Solo el administrador puede eliminar la cuenta.');
  const hasAcc = !!(lic && lic.email);
  sheet('Eliminar cuenta', h`<p class="alert vencida"><b>Esto no se puede deshacer.</b> Se borran el taller, la cuenta, los usuarios, las órdenes, los clientes, el dinero, las fotos y los comprobantes${hasAcc ? ', en la nube y en este teléfono' : ' de este teléfono'}.${lic && lic.paid ? ' Lo que quede pagado de la licencia se pierde.' : ''}</p>
    <p class="hint">Si quieres conservar algo, guarda antes un respaldo.</p>
    <button type="button" class="btn wide" data-act="backup">Guardar respaldo primero</button>
    ${hasAcc ? field(`Contraseña de la cuenta (${lic.email})`, 'pass', '', 'type="password" autocomplete="current-password"')
      : h`<p class="hint">Este taller no tiene cuenta con contraseña. Se borra lo de este teléfono; para borrar también su registro en nuestro servidor, <a href="${deleteLink()}" target="_blank" rel="noopener">escríbenos por WhatsApp</a>.</p>`}
    ${field('Escribe ELIMINAR para confirmar', 'confirm', '', 'autocomplete="off" autocapitalize="characters"')}
    ${connected() ? h`<p class="hint">Los otros teléfonos del taller quedarán desconectados.</p>` : ''}`,
    async (d, f) => {
      if (d.confirm.trim().toUpperCase() !== 'ELIMINAR') return fail(f, 'Escribe ELIMINAR para confirmar.');
      if (hasAcc) {
        if (!d.pass) return fail(f, 'Escribe la contraseña de la cuenta.');
        let r;
        try { r = await rpc('tm_delete_account', { p_email: lic.email, p_pass: d.pass }); } catch (e) { return fail(f, 'Necesitas internet para borrar la cuenta.'); }
        if (!r.ok) return fail(f, { clave: 'La contraseña no es correcta.', bloqueado: 'Muchos intentos. Espera 15 minutos.' }[r.error] || 'No se pudo borrar.');
      }
      toast('Cuenta eliminada'); await wipeLocal();
      return false;
    }, 'Eliminar todo');
}

/* Aviso arriba: la prueba en Inicio (y en todo lado los últimos 3 días); lo pagado, los últimos 5 días; vencida, siempre */
function licBanner(route) {
  if (!registered()) return '';
  const st = licState();
  if (payPending() && (route === 'inicio' || st.state === 'vencida')) return h`<button class="alert trial" data-act="license">Comprobante de pago en revisión. Te avisamos al aprobarlo.</button>`;
  if (st.state === 'vencida') return h`<button class="alert vencida" data-act="license"><b>${endedText()}</b> Puedes ver y exportar tus datos. Para seguir anotando, <u>activa la app</u>.</button>`;
  if (st.state === 'activa') return st.days <= RENEW_DAYS ? h`<button class="alert trial soon" data-act="license">Tu licencia vence en ${st.days === 1 ? '1 día' : st.days + ' días'}. <u>Renovar</u></button>` : '';
  if (route !== 'inicio' && st.days > 3) return '';
  return h`<button class="alert trial ${st.days <= 3 ? 'soon' : ''}" data-act="license">${daysText(st.days)} de prueba gratis. <u>Activar</u></button>`;
}
function licSettings() {
  const st = licState();
  if (st.lifetime) return h`<h3>Licencia</h3><button class="box" data-act="license">De por vida<small>No tienes que renovar. Número del taller: ${lic.shop}</small></button>${accountBox()}`;
  const text = st.state === 'activa' ? `Activa hasta el ${dt(lic.ends)}` : st.state === 'vencida' ? endedText() : daysText(st.days) + ' de prueba gratis';
  const sub = payPending() ? 'Comprobante de pago en revisión' : st.state === 'activa' ? `Plan pagado. Quedan ${st.days} días` : 'Mensual 10 US$, anual 70 US$. Toca para activar';
  return h`<h3>Licencia</h3><button class="box" data-act="license">${text}<small>${sub}${lic ? '. Número del taller: ' + lic.shop : ''}</small></button>${accountBox()}`;
}
const blockedView = what => h`<div class="empty"><p>${endedText()} No se puede ${what}, pero todo lo anotado sigue aquí para verlo y exportarlo.</p><button class="btn primary" data-act="license">Activar la app</button></div>`;

/* Lo que se puede hacer con la licencia vencida: ver, compartir y exportar */
const accountBox = () => lic && lic.email && isAdmin() ? h`<button class="box" data-act="account">Cuenta: ${lic.email}<small>Para entrar desde otro teléfono. Toca para cambiar la contraseña</small></button>` : '';
const READ_ONLY_OK = new Set(['account', 'delaccount', 'receipt', 'wa', 'backup', 'csv', 'logout', 'theme', 'install', 'syncnow', 'connect', 'newcode', 'pin', 'license', 'rate', 'payhint']);
function guard(act) {
  if (!blocked() || READ_ONLY_OK.has(act)) return true;
  licenseSheet();
  return false;
}
