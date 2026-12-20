/* Ajustes, mensajes, fotos, respaldo y arranque. */
'use strict';
let installEvent = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; });

async function hashPin(pin) {
  if (!window.crypto || !crypto.subtle) return 'x' + pin;
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('conexiones:' + pin));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function logoFrom(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 256 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/png');
}

function viewSettings() {
  const c = S.cfg;
  const common = h`${uses('bs') ? h`<h3>Tasa del día</h3><button class="box" data-act="rate">${rateLabel()}<small>${c.rateRef === 'manual' ? 'La escribes tú' : 'Se actualiza sola con internet'}</small></button>` : ''}
    <h3>Tu usuario</h3><p class="hint">${me.name}, ${isAdmin() ? 'administrador' : 'técnico. ' + shareText(me)}</p>
    <button class="btn wide" data-act="pin">Cambiar mi PIN</button>
    <button class="btn wide" data-act="logout">Cambiar de usuario</button>
    <button class="btn wide" data-act="theme">${c.theme === 'claro' ? 'Usar tema oscuro' : 'Usar tema claro (para el sol)'}</button>
    <p class="hint">Versión 2.8. ${connected() ? 'Sincronizado con el taller.' : 'Los datos se guardan solo en este teléfono.'}</p>`;
  if (!isAdmin()) return h`${licSettings()}${common}`;
  return h`${licSettings()}<h3>Usuarios y porcentajes</h3>
    ${S.users.map(u => h`<button class="row" data-act="edituser" data-id="${u.id}"><span class="grow"><b>${u.name}</b><small>${u.role === 'admin' ? 'Administrador, ve todo' : shareText(u)}${u.active === false ? '. Desactivado' : ''}</small></span></button>`)}
    <button class="btn wide" data-act="newuser">Agregar trabajador o usuario</button>
    <h3>Reparto del dinero</h3><button class="box" data-act="funds">${fundsSummary() || 'Todo a ' + fundName('capital')}<small>Apartados donde va lo que no es del trabajador. Toca para cambiar nombres y porcentajes.</small></button>
    <h3>Sincronización</h3>
    ${connected() ? h`<p class="hint">${c && cloud.at ? 'Última vez: ' + dtime(cloud.at) : 'Todavía no se ha sincronizado.'}</p>
      <div class="box code">${cloud.code}<small>Código del taller. Escríbelo en los otros teléfonos y no lo compartas con nadie más.</small></div>
      <button class="btn wide" data-act="syncnow">Sincronizar ahora</button>
      <button class="btn wide" data-act="newcode">Cambiar el código (si alguien más lo conoce)</button>`
      : h`<p class="hint">Este teléfono todavía no está conectado con los otros.</p><button class="btn primary wide" data-act="connect">Conectar con la nube</button>`}
    <h3>Tu negocio</h3><button class="box" data-act="biz">${c.name}<small>${[c.address, c.phone].filter(Boolean).join('. ') || 'Toca para poner tus datos'}</small></button>
    <h3>Tipo de taller</h3><button class="box" data-act="kind">${T().label}<small>${T().hint}</small></button>
    <h3>Moneda</h3><button class="box" data-act="currency">${money_().label}<small>Los precios se ven y se anotan en esta moneda</small></button>
    <h3>Respaldo</h3><p class="hint">${connected() ? 'Los datos también están en la nube. Un respaldo de vez en cuando no sobra.' : 'Todo se guarda solo en este teléfono. Guarda un respaldo cada semana y envíalo a tu WhatsApp o Drive.'}</p>
    <p class="hint">${c.lastBackup ? 'Último respaldo: ' + dtime(c.lastBackup) : 'Aún no has hecho ninguno.'}</p>
    <button class="btn primary wide" data-act="backup">Guardar respaldo</button>
    ${connected() ? '' : h`<label class="btn wide">Restaurar un respaldo<input type="file" accept=".json,application/json" hidden data-restore></label>`}
    ${window.Android ? '' : h`<button class="btn wide" data-act="install">Instalar en este teléfono</button>`}
    ${common}
    <h3>Eliminar cuenta</h3><p class="hint">Si ya no vas a usar Mi Taller, puedes borrar tu cuenta y todos los datos del taller.</p>
    <button class="btn wide danger" data-act="delaccount">Eliminar mi cuenta y mis datos</button>`;
}

function shareText(u) {
  return `Gana ${String(techPct(u)).replace('.', ',')}%${u.sales ? '' : '. Sin parte en ventas'}`;
}
async function saveMember(n, f) {
  const cred = cloud.creds[me.id];
  let r;
  try { r = await rpc('tm_save_member', { p_token: cred && cred.token, p_member: n }); }
  catch (e) { return fail(f, 'Para cambiar usuarios necesitas internet.'); }
  if (!r.ok) return fail(f, { nombre: 'Ya hay un usuario con ese nombre.', permiso: 'No tienes permiso.', sesion: 'Sal y vuelve a entrar.' }[r.error] || 'No se pudo guardar.');
  await setMembers(r.members);
  if (n.id === me.id && n.pin) { cred.pin = n.pin; await saveCloud(); }
  await record((userById(n.id) ? 'Guardó el usuario ' : 'Creó el usuario ') + n.name);
  return true;
}
/* Porcentaje de la ganancia para el trabajador; el resto va a los apartados del taller.
   Se guarda como [p, resto/2, resto/2] para que los teléfonos con versiones viejas calculen igual. */
function weightsFrom(v) {
  const t = String(v == null ? '' : v).trim(), p = Number(t.replace(',', '.'));
  return t !== '' && p >= 0 && p <= 100 ? [p, (100 - p) / 2, (100 - p) / 2] : null;
}
const pctField = (label, name, value) => field(label, name, value, 'inputmode="decimal" autocomplete="off" placeholder="50"');
const pinField = (label, name) => field(label, name, '', 'type="password" inputmode="numeric" autocomplete="new-password" maxlength="8"');
const validPin = p => /^\d{4,8}$/.test(p || '');

function userSheet(id) {
  const u = id ? userById(id) : null;
  sheet(u ? 'Editar usuario' : 'Nuevo usuario', h`${field('Nombre', 'name', u ? u.name : '')}
    ${select('Puede', 'role', [['tecnico', 'Técnico: ve su pago, no el dinero'], ['admin', 'Administrador: ve todo']], u ? u.role : 'tecnico')}
    <div data-tech>${pctField('Porcentaje de la ganancia que gana', 'pct', u && u.role === 'tecnico' ? String(techPct(u)).replace('.', ',') : 50)}
    <p class="hint">El resto va a los apartados del taller: ${fundsSummary() || 'capital'}. Se cambian en Ajustes > Reparto del dinero.</p>
    ${select('¿También gana por vender accesorios?', 'sales', [['si', 'Sí'], ['no', 'No']], u && u.sales ? 'si' : 'no')}</div>
    ${pinField(u ? 'PIN nuevo (vacío para no cambiarlo)' : 'PIN (4 a 8 números)', 'pin')}
    ${u && u.id !== me.id ? select('Acceso', 'active', [['si', 'Activo'], ['no', 'Desactivado']], u.active === false ? 'no' : 'si') : ''}`,
    async (d, f) => {
      const name = d.name.trim();
      if (!name) return fail(f, 'Falta el nombre.');
      if (S.users.some(x => x.id !== (u && u.id) && x.name.toLowerCase() === name.toLowerCase())) return fail(f, 'Ya hay un usuario con ese nombre.');
      if ((!u || d.pin) && !validPin(d.pin)) return fail(f, 'El PIN lleva de 4 a 8 números.');
      const weights = weightsFrom(d.pct);
      if (d.role === 'tecnico' && !weights) return fail(f, 'Escribe un porcentaje entre 0 y 100.');
      if (u && u.id === me.id && d.role !== 'admin') return fail(f, 'No puedes quitarte a ti mismo el permiso de administrador.');
      const n = { ...(u || { id: uid() }), name, role: d.role, weights: weights || [1, 1, 1], sales: d.sales === 'si', active: d.active !== 'no' };
      if (d.pin) n.pin = await hashPin(d.pin);
      if (connected()) { if (!await saveMember(n, f)) return false; }
      else { await save('users', n); if (u && u.id === me.id) me = n; }
      render(); toast('Usuario guardado');
    }, 'Guardar', f => {
      const show = () => { $('[data-tech]', f).hidden = f.elements.role.value === 'admin'; };
      f.elements.role.onchange = show; show();
    });
}

/* Apartados: nombre y % de cada uno (deben sumar 100). Capital no se borra; los demás se apagan. */
function fundsSheet(draft) {
  const list = draft ? draft.list : activeFunds().map(f => ({ ...f }));
  const row = (f, i) => h`<div class="fundrow"><input type="hidden" name="id${i}" value="${f.id}">
    <div class="two">${field('Apartado ' + (i + 1), 'name' + i, f.name, 'maxlength="30" autocomplete="off" placeholder="Ej: Ahorro, Local, Socio"')}${pctField('%', 'pct' + i, String(f.pct).replace('.', ','))}</div>
    ${f.id === 'capital' ? h`<p class="hint">Este no se borra: recibe las pérdidas y los centavos sueltos. Puedes cambiarle el nombre o ponerle 0%.</p>` : h`<label class="check"><input type="checkbox" name="del${i}" ${f.del ? raw('checked') : ''}> Quitar este apartado</label>`}</div>`;
  sheet('Reparto del dinero', h`<p class="hint">Primero se recupera lo invertido. De la ganancia, cada trabajador se lleva su porcentaje (se pone en su usuario) y <b>el resto</b> se reparte en estos apartados. Deben sumar 100%.</p>
    ${field('Nombre del pago al trabajador', 'payName', draft ? draft.payName : fundName('sueldo'), 'maxlength="30" autocomplete="off"')}
    ${list.map(row)}<p class="live" data-sum></p>
    ${list.length < 8 ? h`<button type="button" class="btn wide" data-addfund>Agregar otro apartado</button>` : ''}
    <p class="hint">Cuenta para lo que se entregue de ahora en adelante. Lo ya entregado no cambia.</p>`,
    async (d, f) => {
      const next = [], seen = new Set();
      const payName = d.payName.trim().slice(0, 30);
      if (!payName) return fail(f, 'Ponle nombre al pago del trabajador.');
      for (let i = 0; i < list.length; i++) {
        const id = d['id' + i], name = (d['name' + i] || '').trim().slice(0, 30), del = !!d['del' + i] && id !== 'capital';
        if (del) { const old = allFunds().find(x => x.id === id); if (old) next.push({ ...old, off: true }); continue; }
        if (!id && !name) continue; // fila nueva vacía
        const pct = Number(String(d['pct' + i]).replace(',', '.'));
        if (!name) return fail(f, `Ponle nombre al apartado ${i + 1}.`);
        if (seen.has(name.toLowerCase()) || name.toLowerCase() === payName.toLowerCase()) return fail(f, `El nombre "${name}" está repetido.`);
        if (!(pct >= 0 && pct <= 100) || String(d['pct' + i]).trim() === '') return fail(f, `Escribe el % de ${name} (de 0 a 100).`);
        seen.add(name.toLowerCase());
        next.push({ id: id || 'a' + uid(), name, pct: Math.round(pct * 100) / 100 });
      }
      const total = next.filter(x => !x.off).reduce((a, x) => a + x.pct, 0);
      if (Math.abs(total - 100) > 0.01) return fail(f, `Los apartados suman ${String(Math.round(total * 100) / 100).replace('.', ',')}%. Deben sumar 100%.`);
      const off = allFunds().filter(x => x.off && !next.some(y => y.id === x.id));
      S.cfg.funds = [...next.filter(x => !x.off), ...off, ...next.filter(x => x.off)];
      S.cfg.payName = payName === FUND_NAME.sueldo ? '' : payName;
      await saveCfg(); await record('Cambió el reparto: ' + fundsSummary()); render(); toast('Reparto guardado');
    }, 'Guardar', f => {
      const sum = () => {
        let t = 0;
        for (let i = 0; i < list.length; i++) if (!(f.elements['del' + i] || {}).checked) t += Number(String(f.elements['pct' + i].value).replace(',', '.')) || 0;
        const ok = Math.abs(t - 100) < 0.01;
        $('[data-sum]', f).innerHTML = val(h`<span class="${ok ? 'good' : 'bad'}">Suman ${String(Math.round(t * 100) / 100).replace('.', ',')}%${ok ? '' : ' (deben sumar 100%)'}</span>`);
      };
      f.addEventListener('input', sum); f.addEventListener('change', sum); sum();
      const add = $('[data-addfund]', f);
      if (add) add.onclick = () => fundsSheet({ payName: f.elements.payName.value, list: [...list.map((x, i) => ({ ...x, name: f.elements['name' + i].value, pct: f.elements['pct' + i].value, del: !!(f.elements['del' + i] || {}).checked })), { id: '', name: '', pct: 0 }] });
    });
}

const appActions = {
  funds: () => fundsSheet(), delaccount: () => deleteSheet(),
  rate: () => rateSheet(), csv: () => exportCsv(), license: () => licenseSheet(), account: () => accountSheet(),
  biz() {
    const c = S.cfg;
    sheet('Tu negocio', h`${field('Nombre', 'name', c.name)}${field('Dirección', 'address', c.address)}${field('WhatsApp o teléfono', 'phone', c.phone)}${field('Horario', 'hours', c.hours)}${field('Garantía usual (meses)', 'warranty', c.warranty, 'type="number" min="0" max="24"')}
      ${select('Color de la app', 'color', Object.keys(BRAND_COLORS).map(k => [k, cap(k)]), c.color)}
      <label class="f"><span>Logo (sale en el recibo)</span><input type="file" name="logo" accept="image/*"></label>
      ${c.logo ? h`<label class="check"><input type="checkbox" name="nologo"> Quitar el logo actual</label>` : ''}`,
      async d => {
        Object.assign(c, { name: d.name.trim() || 'Mi taller', address: d.address.trim(), phone: d.phone.trim(), hours: d.hours.trim(), warranty: Number(d.warranty) || 0, color: d.color });
        if (d.nologo) c.logo = ''; else if (d.logo && d.logo.size) c.logo = await logoFrom(d.logo);
        await saveCfg(); applyBrand(); render();
      });
  },
  kind() {
    const c = S.cfg;
    sheet('Tipo de taller', h`${select('¿Qué tipo de taller tienes?', 'kind', Object.entries(TALLERES).map(([k, t]) => [k, t.label]), c.template)}
      <p class="hint">Cambia los datos que se piden al recibir, las fallas, los servicios y las palabras. Las órdenes que ya tienes se conservan.</p>`,
      async d => { c.template = d.kind; applyShop(); await saveCfg(); render(); toast('Listo, la app ahora es de ' + T().label.toLowerCase()); });
  },
  currency() {
    const c = S.cfg;
    if (S.orders.length || S.sales.length || S.products.length || S.movements.length) return sheet('Moneda', h`<p>Ya hay movimientos anotados en ${money_().label.toLowerCase()}. Para no mezclar cifras, la moneda ya no se puede cambiar.</p>`, null, '');
    sheet('Moneda', h`${select('¿En qué moneda cobras?', 'money', Object.entries(MONEY).map(([k, m]) => [k, m.label]), c.money)}`,
      async d => { c.money = d.money; applyShop(); await saveCfg(); render(); fetchRates(false).then(ok => ok && render()); });
  },
  newuser: () => userSheet(), edituser: id => userSheet(id),
  logout: () => signIn(), connect: () => cloudSheet(),
  newcode: () => confirmSheet('Cambiar el código', 'El código actual deja de servir para conectar teléfonos nuevos. Los que ya están conectados siguen funcionando.', 'Cambiar', newCode),
  async syncnow() { await syncNow(); render(); toast(netState === 'ok' ? 'Sincronizado' : 'Sin conexión. Se intenta de nuevo sola'); },
  async backup() {
    const data = { app: 'conexiones-taller', version: 1, at: Date.now() };
    for (const s of DB.STORES) if (s !== 'outbox' && s !== 'synced') data[s] = await DB.all(s);
    data.kv = data.kv.filter(x => x.id !== 'sync'); // el respaldo no lleva las llaves de acceso
    const ok = await shareFile(new File([JSON.stringify(data)], `respaldo-taller-${dayKey(Date.now())}.json`, { type: 'application/json' }));
    if (ok) { S.cfg.lastBackup = Date.now(); await saveCfg(); render(); }
  },
  async install() {
    if (installEvent) { installEvent.prompt(); installEvent = null; return; }
    sheet('Instalar la app', h`<p><b>Android (Chrome):</b> menú de los tres puntos, luego "Instalar app" o "Agregar a pantalla principal".</p><p><b>iPhone (Safari):</b> botón compartir, luego "Agregar a inicio".</p>`);
  },
  async theme() { S.cfg.theme = S.cfg.theme === 'claro' ? 'oscuro' : 'claro'; await saveCfg(); render(); },
  pin() {
    sheet('Cambiar mi PIN', h`${pinField('PIN nuevo (4 a 8 números)', 'pin')}${pinField('Repítelo', 'again')}`,
      async (d, f) => {
        if (!validPin(d.pin)) return fail(f, 'Usa de 4 a 8 números.');
        if (d.pin !== d.again) return fail(f, 'No coinciden.');
        const n = { ...me, pin: await hashPin(d.pin) };
        if (connected()) { if (!await saveMember(n, f)) return false; }
        else { await save('users', n); me = n; }
        toast('PIN cambiado');
      });
  },
  wa(id) {
    const o = S.orders.find(x => x.id === id), c = clientOf(o), s = Calc.settle(o, S.cfg.weights), name = c.name.split(' ')[0];
    const amount = v => usd(v) + (rate() ? ` (${inBs(v)})` : '');
    const msgs = {
      recibido: `Hola ${name}, recibimos tu ${W.noun()} ${device(o)} en ${S.cfg.name}. Orden ${orderNo(o)}.${o.estimate ? ' Presupuesto: ' + amount(o.estimate) + '.' : ''} Te avisamos cualquier novedad.`,
      avance: `Hola ${name}, tu ${W.noun()} ${device(o)} (orden ${orderNo(o)}) está: ${STATUS[o.status].toLowerCase()}.`,
      listo: `Hola ${name}, tu ${W.noun()} ${device(o)} ya está list${W.a()} para retirar en ${S.cfg.name}.${s.balance ? ' Total pendiente: ' + amount(s.balance) + '.' : ''} ${S.cfg.hours ? ' Horario: ' + S.cfg.hours : ''}`,
      cobro: `Hola ${name}, te recordamos el saldo de ${amount(s.balance)} de la orden ${orderNo(o)}. ¡Gracias!`,
    };
    const first = o.status === 'listo' ? 'listo' : o.status === 'entregado' && s.balance ? 'cobro' : o.status === 'recibido' ? 'recibido' : 'avance';
    sheet('Avisar por WhatsApp', h`${select('Mensaje', 'kind', [['recibido', cap(W.noun()) + ' recibid' + W.a()], ['avance', 'Cómo va'], ['listo', 'Ya está listo'], ['cobro', 'Recordar saldo']], first)}${area('Texto', 'text', msgs[first])}<a class="btn primary wide" id="go" target="_blank" rel="noopener">Abrir WhatsApp</a>`,
      null, '', f => {
        const go = () => $('#go', f).href = `https://wa.me/${Calc.waPhone(c.phone)}?text=${encodeURIComponent(f.elements.text.value)}`;
        f.elements.kind.onchange = () => { f.elements.text.value = msgs[f.elements.kind.value]; go(); };
        f.elements.text.oninput = go; go();
      });
  },
  async receipt(id) {
    const o = S.orders.find(x => x.id === id), file = await receiptImage(o), url = URL.createObjectURL(file);
    sheet('Recibo', h`<img class="receipt" src="${url}" alt="Recibo de la orden ${orderNo(o)}"><button type="button" class="btn primary wide" id="send">Compartir</button>`,
      null, '', f => $('#send', f).onclick = () => shareFile(file));
  },
};

async function receiptImage(o) {
  await document.fonts.ready;
  const c = clientOf(o), s = Calc.settle(o, S.cfg.weights), RW = 720, lines = [];
  const add = (text, size = 26, weight = 400, gap = 8, color = '#14181f') => lines.push({ text, size, weight, gap, color });
  add(S.cfg.name, 46, 700, 4); if (S.cfg.address) add(S.cfg.address, 22); if (S.cfg.phone) add('WhatsApp ' + S.cfg.phone, 22, 400, 30);
  add((o.status === 'entregado' ? 'Comprobante de entrega ' : 'Orden de recepción ') + orderNo(o), 32, 700);
  add(dtime(o.status === 'entregado' ? o.deliveredAt : o.createdAt), 22, 400, 26);
  add('Cliente: ' + c.name); if (c.phone) add('Teléfono: ' + c.phone);
  add(cap(W.noun()) + ': ' + device(o)); for (const [k, v] of deviceInfo(o.device, false, true)) add(k + ': ' + v);
  if (o.fault) add('Falla: ' + o.fault);
  if (o.checks.length) add('Llega con: ' + o.checks.join(', '));
  if (o.accessories.length) add('Deja: ' + o.accessories.join(', '));
  if (o.status === 'entregado' && o.work) add('Trabajo: ' + o.work.replace(/\n/g, ', '));
  add(' ', 10);
  if (s.price) add('Total: ' + usd(s.price), 34, 700); else if (o.estimate) add('Presupuesto: ' + usd(o.estimate), 32, 700);
  if (s.paid) add('Pagado: ' + usd(s.paid)); if (s.price && s.balance) add('Pendiente: ' + usd(s.balance), 26, 700);
  if (rate() && (s.price || o.estimate)) add(`Tasa ${nf.format(rate())} Bs por $ (puede variar)`, 20);
  add(' ', 10);
  add(o.status === 'entregado' ? (o.warranty ? `Garantía de ${o.warranty} ${o.warranty === 1 ? 'mes' : 'meses'} sobre el trabajo realizado. ${T().terms}` : 'Sin garantía.') : `Presenta este recibo para retirar tu ${W.noun()}.`, 21);
  if (S.cfg.hours) add('Horario: ' + S.cfg.hours, 21);

  const cv = document.createElement('canvas'), g = cv.getContext('2d');
  const font = l => `${l.weight} ${l.size}px ${l.weight > 500 ? 'Titulos' : 'Texto'}, sans-serif`;
  const rows = [];
  for (const l of lines) {
    g.font = font(l);
    let cur = '';
    for (const word of String(l.text).split(/\s+/)) {
      const next = cur ? cur + ' ' + word : word;
      if (cur && g.measureText(next).width > RW - 96) { rows.push({ ...l, text: cur, gap: 2 }); cur = word; } else cur = next;
    }
    rows.push({ ...l, text: cur });
  }
  const logo = S.cfg.logo ? await fetch(S.cfg.logo).then(r => r.blob()).then(createImageBitmap).catch(() => null) : null, top = logo ? 130 : 0;
  cv.width = RW; cv.height = rows.reduce((a, r) => a + r.size * 1.3 + r.gap, 110) + top;
  g.fillStyle = '#fff'; g.fillRect(0, 0, RW, cv.height);
  g.fillStyle = (BRAND_COLORS[S.cfg.color] || BRAND_COLORS.naranja)[0]; g.fillRect(0, 0, RW, 16);
  if (logo) { const k = Math.min(110 / logo.height, 300 / logo.width); g.drawImage(logo, 48, 40, logo.width * k, logo.height * k); }
  let y = 60 + top; g.textBaseline = 'top';
  for (const r of rows) { g.font = font(r); g.fillStyle = r.color; g.fillText(r.text, 48, y); y += r.size * 1.3 + r.gap; }
  const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  return new File([blob], `orden-${o.serie || ''}${o.number}.png`, { type: 'image/png' });
}

/* Fotos: se reducen antes de guardarlas */
async function addPhoto(orderId, file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas'); cv.width = img.width * k; cv.height = img.height * k;
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  const photo = { id: uid(), data: cv.toDataURL('image/jpeg', 0.75) };
  await DB.put('photos', photo);
  const o = getOrder(orderId); o.photos.push(photo.id); await putOrder(o, 'Foto guardada');
}
async function loadPhotos() {
  const box = $('[data-photos]'); if (!box) return;
  const o = S.orders.find(x => x.id === box.dataset.photos);
  for (const pid of o.photos) {
    let p = await DB.get('photos', pid);
    if (!p && connected() && cloud.creds[me.id]) {
      try { const r = await rpc('tm_photo', { p_token: cloud.creds[me.id].token, p_id: pid }); if (r.data) { p = r.data; await DB.putRaw('photos', p); } } catch (e) { /* sin internet */ }
    }
    if (!p || !/^data:image\//.test(p.data)) continue;
    const b = document.createElement('button'), i = new Image();
    i.src = p.data; i.alt = 'Foto ' + W.del(); b.append(i); box.append(b);
    b.onclick = () => sheet('Foto', h`<img class="receipt" src="${p.data}" alt="Foto ${W.del()}">`, async () => {
      const n = getOrder(o.id); n.photos = n.photos.filter(x => x !== pid); await DB.del('photos', pid); await putOrder(n, 'Foto borrada');
    }, 'Borrar foto');
  }
}

async function restore(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { return toast('Ese archivo no es un respaldo válido'); }
  const valid = data && data.app === 'conexiones-taller' && DB.STORES.every(s => (data[s] === undefined && ['users', 'log', 'outbox', 'synced'].includes(s)) || (Array.isArray(data[s]) && data[s].every(v => v && typeof v.id === 'string')));
  if (!valid) return toast('Ese archivo no es un respaldo válido');
  confirmSheet('Restaurar respaldo', `Reemplaza todo lo que hay en este teléfono por el respaldo del ${dtime(data.at)}: ${data.orders.length} órdenes y ${data.products.length} artículos.`, 'Reemplazar todo', async () => {
    // Un respaldo de la versión 1 no trae usuarios: se conservan los de este teléfono
    const kv = [...data.kv.filter(x => x.id !== 'lic'), ...(lic ? [lic] : [])]; // la prueba es del teléfono, no del respaldo
    await DB.replaceAll({ ...data, kv, users: data.users && data.users.length ? data.users : S.users, log: data.log || S.log });
    await loadState(); await adopt(); await signIn(); toast('Respaldo restaurado');
  });
}

/* Botón "atrás" de Android: true si la app lo usó */
window.appBack = () => {
  if ($('#sheet').open) { $('#sheet').close(); return true; }
  const name = location.hash.replace(/^#\//, '').split('/')[0] || 'inicio';
  if (name === 'inicio' || !me) return false;
  const back = ROUTES[name] && ROUTES[name][2];
  location.hash = back || '#/inicio';
  return true;
};

/* ---- Navegación ---- */
const ROUTES = {
  inicio: ['Inicio', viewHome], ordenes: [() => W.Nouns(), viewOrders], orden: ['Orden', viewOrder, '#/ordenes'], recibir: [() => 'Recibir ' + W.noun(), () => viewIntake(), '#/inicio'],
  editar: ['Editar orden', viewIntake, '#/ordenes'], inventario: ['Inventario', viewInventory], producto: ['Artículo', viewProduct, '#/inventario'], venta: ['Venta', viewSale, '#/inicio'],
  dinero: ['Dinero', viewMoney], reportes: ['Reportes', viewReports, '#/dinero'], tecnico: ['Resumen', viewTech, '#/dinero'], actividad: ['Actividad', viewActivity, '#/dinero'], clientes: ['Clientes', viewClients, '#/dinero'], cliente: ['Cliente', viewClient, '#/clientes'], ajustes: ['Ajustes', viewSettings, '#/inicio'],
};
let lastHash = null;
function render() {
  const [name, arg] = location.hash.replace(/^#\//, '').split('/');
  if (!me) return;
  const key = ROUTES[name] && (isAdmin() || !['reportes', 'actividad', 'tecnico'].includes(name)) ? name : 'inicio', [title, view, back] = ROUTES[key];
  applyParts();
  const heading = typeof title === 'function' ? title() : title;
  const main = $('#main'), y = lastHash === location.hash ? window.scrollY : 0;
  lastHash = location.hash;
  document.documentElement.dataset.theme = S.cfg.theme; applyBrand();
  $('#top').innerHTML = val(h`${back ? h`<a class="ico" href="${back}" aria-label="Volver">${icon('back')}</a>` : ''}<h1>${key === 'inicio' ? S.cfg.name : key === 'dinero' && !isAdmin() ? 'Mi pago' : heading}</h1>
    ${uses('bs') ? h`<button class="rate" data-act="rate">${rateLabel()}</button>` : ''}<a class="ico" href="#/ajustes" aria-label="Ajustes">${icon('gear')}</a><span id="net" hidden></span>`);
  const locked = blocked() && { recibir: 'recibir más ' + W.nouns(), editar: 'editar órdenes', venta: 'registrar ventas' }[key];
  main.innerHTML = val(licBanner(key)) + val(locked ? blockedView(locked) : view(arg));
  const tab = { orden: 'ordenes', editar: 'ordenes', producto: 'inventario', tecnico: 'dinero', reportes: 'dinero', actividad: 'dinero', clientes: 'dinero', cliente: 'dinero' }[key] || key;
  $('#nav').innerHTML = val([['inicio', 'home', 'Inicio'], ['ordenes', T().icon, W.Nouns()], ['recibir', 'plus', 'Recibir'], ['inventario', 'box', 'Inventario'], ['dinero', 'money', isAdmin() ? 'Dinero' : 'Mi pago']]
    .map(([r, i, t]) => h`<a href="#/${r}" class="${r === 'recibir' ? 'main' : ''}" ${r === tab ? raw('aria-current="page"') : ''}>${icon(i)}<span>${t}</span></a>`));
  window.scrollTo(0, y);
  paintNet();
  loadPhotos();
}

const ACTIONS = Object.assign({}, orderActions, gestionActions, appActions);
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) { e.preventDefault(); if (!guard(b.dataset.act)) return; ACTIONS[b.dataset.act](b.dataset.id, b.dataset.i === undefined ? undefined : Number(b.dataset.i)); return; }
  const r = e.target.closest('[data-range]');
  if (r) {
    const today = dayKey(Date.now()), v = r.dataset.range;
    period = { to: today, from: v === 'mes' ? today.slice(0, 8) + '01' : v === 'todo' ? '2000-01-01' : dayKey(Date.now() - Number(v) * 864e5) };
    render();
  }
});
document.addEventListener('input', e => {
  if (!e.target.matches('[data-search]')) return;
  const q = e.target.value.trim().toLowerCase();
  document.querySelectorAll('#list [data-text]').forEach(x => x.hidden = !x.dataset.text.includes(q));
});
document.addEventListener('change', async e => {
  const t = e.target;
  if ((t.dataset.status || t.dataset.photo || t.hasAttribute('data-restore')) && !guard('editar')) { t.value = ''; render(); return; }
  if (t.dataset.status) setStatus(t.dataset.status, t.value);
  else if (t.dataset.photo && t.files[0]) addPhoto(t.dataset.photo, t.files[0]).catch(() => toast('No se pudo guardar la foto'));
  else if (t.hasAttribute('data-restore') && t.files[0]) { await restore(t.files[0]); t.value = ''; }
  else if (t.hasAttribute('data-period') && t.value) { period[t.name] = t.value; render(); }
  else if (t.name === 'who' && !t.closest('dialog')) { activityUser = t.value; render(); }
  else if (t.name === 'cname') {
    const c = S.clients.find(x => x.name === t.value);
    if (c) { const f = t.form; f.elements.cphone.value = c.phone || ''; f.elements.cedula.value = c.cedula || ''; }
  }
});
let sending = false;
document.addEventListener('submit', async e => {
  if (e.target.id !== 'intake') return;
  e.preventDefault();
  if (sending || !guard('editar')) return;
  sending = true;
  try { await submitIntake(e.target); } catch (err) { toast('No se pudo guardar: ' + err.message); }
  sending = false;
});

async function loadState() {
  for (const s of ['orders', 'products', 'sales', 'clients', 'movements', 'users', 'log']) S[s] = await DB.all(s);
  S.cfg = { ...DEFAULT_CFG, ...(await DB.get('kv', 'cfg')) };
  applyParts();
  cloud = (await DB.get('kv', 'sync')) || null;
  lic = (await DB.get('kv', 'lic')) || null;
}

/* ---- Acceso ---- */
function gate(body, onSubmit) {
  const d = $('#lock');
  d.innerHTML = val(h`<form novalidate>${body}<p class="err" role="alert"></p></form>`);
  d.hidden = false;
  const f = d.firstElementChild;
  let busy = false;
  f.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    try { await onSubmit(Object.fromEntries(new FormData(f)), f); } catch (err) { $('.err', f).textContent = 'No se pudo: ' + err.message; }
    busy = false;
  };
  return f;
}
const enter = user => { me = user; cart = []; activityUser = ''; $('#lock').hidden = true; if (location.hash && location.hash !== '#/inicio') location.hash = '#/inicio'; else render(); syncNow(); fetchRates(false).then(ok => ok && me && !$('#sheet').open && !$('#intake') && render()); };
const connectLink = () => connected() ? '' : h`<button type="button" class="link" data-act="connect">Conectar con el taller ya creado</button>`;

/* Con la nube: si este teléfono ya conoce tu PIN entra sin esperar; si no, lo comprueba en línea */
async function cloudEnter(u, pinHash, f) {
  const cred = cloud.creds[u.id];
  const no = m => { f.elements.pin.value = ''; $('.err', f).textContent = m; };
  if (cred && cred.pin === pinHash) { localStorageSet('ultimo', u.id); return enter(u); }
  let r;
  try { r = await loginMember(cloud.code, u.id, pinHash); }
  catch (e) { return no(cred ? 'PIN incorrecto' : 'La primera vez en este teléfono necesitas internet.'); }
  if (!r.ok) return no({ codigo: 'El código del taller cambió. Pídele el nuevo al administrador y conéctate otra vez.', pin: 'PIN incorrecto', bloqueado: 'Muchos intentos. Espera 5 minutos.', inactivo: 'Este usuario está desactivado.' }[r.error] || 'No se pudo entrar.');
  localStorageSet('ultimo', u.id); enter(u);
}

function signIn() {
  me = null;
  if ($('#sheet').open) $('#sheet').close();
  $('#top').innerHTML = $('#main').innerHTML = $('#nav').innerHTML = '';
  if (!S.users.length) return setup();
  const users = S.users.filter(u => u.active !== false);
  gate(h`${S.cfg.logo ? h`<img class="logo" src="${S.cfg.logo}" alt="">` : ''}<h2>${S.cfg.name}</h2>${select('¿Quién eres?', 'user', users.map(u => [u.id, u.name]), localStorageGet('ultimo'))}
    ${field('PIN', 'pin', '', 'type="password" inputmode="numeric" autocomplete="off" maxlength="8"')}<button class="btn primary wide">Entrar</button>${connectLink()}`,
    async (d, f) => {
      const u = userById(d.user);
      if (connected()) return u && cloudEnter(u, await hashPin(d.pin), f);
      if (u && await hashPin(d.pin) === u.pin) { localStorageSet('ultimo', u.id); enter(u); }
      else { f.elements.pin.value = ''; $('.err', f).textContent = 'PIN incorrecto'; }
    });
}
const localStorageGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const localStorageSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* no es esencial */ } };

/* Primera vez: administrador, técnico principal y, si quiere, el segundo técnico */
function welcome() {
  const back = lic && lic.email; // entró con su cuenta pero su taller no estaba en la nube
  const f = gate(h`<h2>${back ? 'Hola de nuevo' : 'Bienvenido'}</h2>
    ${back ? h`<p class="hint">Entraste con <b>${lic.email}</b> y sigues con tu misma licencia. Tus órdenes estaban solo en el otro teléfono; para no perderlas otra vez, sube tu taller a la nube en Ajustes.</p>` : ''}
    <p class="hint">Elige tu tipo de taller. La app se ajusta a tu trabajo y lo puedes cambiar después.</p>
    <div class="kinds">${Object.entries(TALLERES).map(([k, t]) => h`<label class="kind"><input type="radio" name="kind" value="${k}"><span>${icon(t.icon)}<b>${t.label}</b><small>${t.hint}</small></span></label>`)}</div>
    <button class="btn primary wide">Continuar</button>
    ${back ? '' : h`<button type="button" class="btn wide" data-login>Ya tengo cuenta: entrar</button>`}${connectLink()}`,
    async (d, f) => {
      if (!d.kind) return void ($('.err', f).textContent = 'Toca el tipo de taller que tienes.');
      S.cfg.template = d.kind; S.cfg.warranty = TALLERES[d.kind].warranty; applyShop(); bizStep();
    });
  const b = f.querySelector('[data-login]'); if (b) b.onclick = accountLogin;
}
/* El dueño entra a su taller desde otro teléfono con su correo y contraseña */
function accountLogin() {
  gate(h`<h2>Entrar a mi taller</h2><p class="hint">Escribe el correo y la contraseña con que creaste tu taller. Necesitas internet.</p>
    ${field('Correo', 'email', '', 'type="email" autocomplete="email" autocapitalize="off" inputmode="email"')}
    ${field('Contraseña', 'pass', '', 'type="password" autocomplete="current-password"')}
    <button class="btn primary wide">Entrar</button><button type="button" class="link" data-back>Atrás</button>
    <p class="hint">¿Olvidaste la contraseña? <a href="${passLink()}" target="_blank" rel="noopener">Escríbenos por WhatsApp</a>.</p>`,
    async (d, f) => {
      const err = m => { $('.err', f).textContent = m; };
      if (!validEmail(d.email) || !d.pass) return err('Escribe tu correo y tu contraseña.');
      const btn = $('button.primary', f); btn.disabled = true; btn.textContent = 'Entrando…';
      let r;
      try { r = await rpc('tm_sign_in', { p_email: d.email.trim(), p_pass: d.pass }); } catch (e) { r = null; }
      btn.disabled = false; btn.textContent = 'Entrar';
      if (!r) return err('No hay internet. Conéctate e intenta de nuevo.');
      if (!r.ok) return err(r.error === 'bloqueado' ? 'Muchos intentos. Espera 15 minutos e intenta de nuevo.' : 'Correo o contraseña incorrectos.');
      lic = { id: 'lic', shop: r.shop, email: r.email }; await applyLicense(r.license);
      Object.assign(S.cfg, { name: r.name || S.cfg.name, phone: r.phone ? '+' + r.phone : S.cfg.phone });
      if (r.team) { // su taller está en la nube: se une y baja todo; luego entra con su nombre y PIN
        S.cfg.setupDone = true; await joinShop(r.code, r.members); signIn();
        return toast('Entraste. Elige tu nombre y escribe tu PIN');
      }
      await saveCfg(); welcome();
    }).querySelector('[data-back]').onclick = welcome;
}
function bizStep() {
  const c = S.cfg, hasAcc = !!(lic && lic.email);
  gate(h`<h2>Tu taller</h2><p class="hint">Estos datos salen en los recibos y mensajes.</p>
    ${field('Nombre del taller', 'name', c.name === 'Mi taller' ? '' : c.name, 'placeholder="Taller El Rápido" autocomplete="off"')}
    ${field('WhatsApp del taller', 'phone', c.phone, 'type="tel" placeholder="300 000 0000"')}
    ${field('Ciudad o dirección (opcional)', 'address', c.address, 'autocomplete="off"')}
    ${select('¿En qué moneda cobras?', 'money', Object.entries(MONEY).map(([k, m]) => [k, m.label]), c.money)}
    <h3>Color de tu app</h3>
    <div class="swatches">${Object.entries(BRAND_COLORS).map(([k, [dark]]) => h`<label><input type="radio" name="color" value="${k}" ${k === c.color ? raw('checked') : ''}><span style="background:${dark}" title="${cap(k)}"></span></label>`)}</div>
    ${hasAcc ? '' : h`<h3>Tu cuenta</h3><p class="hint">Con tu correo y contraseña entras a tu taller desde otro teléfono si cambias o pierdes este.</p>
      ${field('Correo', 'email', '', 'type="email" autocomplete="email" autocapitalize="off" inputmode="email" placeholder="tucorreo@gmail.com"')}
      ${field('Contraseña (mínimo 6)', 'pass', '', 'type="password" autocomplete="new-password"')}`}
    <p class="hint">${hasAcc ? 'Necesitas internet un momento.' : 'Para crear el taller necesitas internet, solo esta vez. Empiezas con 15 días de prueba gratis.'}</p>
    <button class="btn primary wide">${hasAcc ? 'Continuar' : 'Crear mi taller'}</button><button type="button" class="link" data-back>Atrás</button>`,
    async (d, f) => {
      const err = m => { $('.err', f).textContent = m; };
      if (!d.name.trim()) return err('Escribe el nombre de tu taller.');
      Object.assign(c, { name: d.name.trim(), phone: d.phone.trim(), address: d.address.trim(), money: d.money, color: d.color || 'naranja' });
      applyShop();
      const phone = Calc.waPhone(c.phone);
      if (phone.length < 10 || phone.length > 15) return err('Escribe el WhatsApp del taller con todos sus números.');
      if (!hasAcc && !validEmail(d.email)) return err('Escribe tu correo. Con él entras a tu taller desde otro teléfono.');
      if (!hasAcc && d.pass.length < 6) return err('La contraseña necesita mínimo 6 letras o números.');
      // Aquí se crea el taller: se registra en el servidor y arranca la prueba (un WhatsApp, una prueba)
      const btn = $('button.primary', f), label = btn.textContent;
      btn.textContent = 'Creando tu taller…'; btn.disabled = true;
      let r;
      try { r = hasAcc ? await registerShop(phone, c.name) : await registerShop(phone, c.name, d.email.trim(), d.pass); } catch (e) { r = null; }
      btn.textContent = label; btn.disabled = false;
      if (!r) return err('No hay internet. Para crear el taller necesitas conexión solo esta vez; después funciona sin internet.');
      if (!r.ok) return err({ telefono: 'Revisa el número de WhatsApp.', correo: 'Revisa el correo.', clave: 'La contraseña necesita mínimo 6 letras o números.',
        correo_existe: 'Ese correo ya tiene un taller. Vuelve atrás y toca «Ya tengo cuenta: entrar».' }[r.error] || 'No se pudo crear el taller. Intenta de nuevo.');
      c.setupDone = true; await saveCfg(); setup();
    }).querySelector('[data-back]').onclick = welcome;
  $('#lock').querySelectorAll('[name=color]').forEach(r => r.onchange = () => { c.color = r.value; applyBrand(); }); // vista previa del color
}
function setup() {
  if (!S.cfg.setupDone) return welcome();
  const worker = i => h`<div class="worker"><h3>Trabajador ${i + 1}${i ? '' : ', opcional'}</h3>${field('Nombre', 'wn' + i, '', 'autocomplete="off"')}
    <div class="two">${pinField('PIN', 'wp' + i)}${pctField('% de la ganancia', 'wc' + i, 50)}</div></div>`;
  let n = 1;
  gate(h`<h2>Crea los usuarios</h2><p class="hint">Cada quien entra con su PIN. Anótalos: el del administrador no se puede recuperar.</p>
    <h3>Administrador (ve todo)</h3>${field('Nombre', 'an', '', 'autocomplete="off"')}${pinField('PIN', 'ap')}
    <div data-workers>${worker(0)}</div>
    <button type="button" class="btn wide" data-addworker>Agregar otro trabajador</button>
    <p class="hint">Lo que no gana el trabajador va a los apartados del taller (${fundsSummary()}). Todo se puede cambiar después en Ajustes, y ahí también puedes agregar más trabajadores.</p>
    <button class="btn primary wide">Crear usuarios</button>${connectLink()}`,
    async (d, f) => {
      const err = m => { $('.err', f).textContent = m; };
      const people = [[d.an, d.ap, 'admin', [1, 1, 1], false]];
      for (let i = 0; i < n; i++) {
        const name = (d['wn' + i] || '').trim(), pin = d['wp' + i] || '';
        if (!name && !pin) continue;
        const w = weightsFrom(d['wc' + i]);
        if (!w) return err(`Escribe el % del trabajador ${i + 1} (de 0 a 100).`);
        people.push([name, pin, 'tecnico', w, false]);
      }
      if (people.some(([n, p]) => !n.trim() || !validPin(p))) return err('Cada usuario necesita nombre y un PIN de 4 a 8 números.');
      if (new Set(people.map(p => p[0].trim().toLowerCase())).size !== people.length) return err('Los nombres no pueden repetirse.');
      for (const [name, pin, role, weights, sales] of people) await save('users', { id: uid(), name: name.trim(), pin: await hashPin(pin), role, weights, sales, active: true });
      await adopt(); signIn();
    });
  $('[data-addworker]').onclick = () => {
    const box = document.createElement('div'); box.innerHTML = val(worker(n++));
    $('[data-workers]').append(box.firstElementChild); $(`[name=wn${n - 1}]`).focus();
  };
}

/* Lo anotado antes de existir usuarios pasa a nombre del técnico principal */
async function adopt() {
  const main = techs()[0];
  if (!main) return;
  for (const store of ['orders', 'sales']) for (const j of S[store].filter(x => x.techId === undefined)) {
    j.techId = main.id; await DB.put(store, j);
  }
  for (const m of S.movements.filter(x => x.fund === 'sueldo' && !x.userId)) { m.userId = main.id; await DB.put('movements', m); }
}

(async function start() {
  await DB.open();
  await loadState();
  document.documentElement.dataset.theme = S.cfg.theme; applyShop();
  window.addEventListener('hashchange', () => { if ($('#sheet').open) $('#sheet').close(); render(); });
  await touchLic();
  signIn();
  const refresh = async () => { if (await fetchRates(false) && me && !$('#sheet').open && !$('#intake')) render(); };
  refresh(); checkLicense();
  window.addEventListener('online', () => { refresh(); syncNow(); checkLicense(); });
  setInterval(async () => { const was = licState().state; await touchLic(); if (licState().state !== was && me && !$('#sheet').open && !$('#intake')) render(); }, 60e3);
  setInterval(checkLicense, 3600e3);
  setInterval(() => { if (!document.hidden) checkPay(); }, 300e3); // comprobante en revisión
  window.addEventListener('offline', () => { netState = 'sin'; paintNet(); });
  setInterval(() => { if (!document.hidden) syncNow(); }, 15000);
  $('#sheet').addEventListener('close', () => setTimeout(syncNow, 300));
  let away = 0; // tras 5 minutos fuera de la app vuelve a pedir el PIN
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { away = Date.now(); return; }
    if (me && away && Date.now() - away > 300e3) signIn();
    refresh(); syncNow();
  });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator && window.TALLER_PWA && !window.Android) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
