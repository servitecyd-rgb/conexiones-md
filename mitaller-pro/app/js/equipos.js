/* Inicio, equipos, recepción y detalle de la orden. */
'use strict';
const device = o => deviceName(o.device);
const clientOf = o => S.clients.find(c => c.id === o.clientId) || { name: 'Cliente', phone: '' };
const isOpen = o => !Calc.CLOSED.includes(o.status);
const late = o => isOpen(o) && o.dueDate && o.dueDate < dayKey(Date.now());
const debtors = () => [...S.orders, ...S.sales].filter(j => { const s = Calc.settle(j, S.cfg.weights); return s.closed && s.balance > 0; });

function orderRow(o) {
  const s = Calc.settle(o, S.cfg.weights);
  return h`<a class="row st-${o.status}" href="#/orden/${o.id}">
    <span class="grow"><b>${device(o)}</b><small>${orderNo(o)} ${clientOf(o).name}${o.techId && techs().length > 1 ? `, técnico ${techName(o.techId)}` : ''}</small>
      <small class="tag">${STATUS[o.status]}${late(o) ? h` <em class="bad">Atrasado</em>` : ''}</small></span>
    <span class="num">${s.price ? usd(s.price) : ''}${s.closed && s.balance ? h`<small class="bad">Debe ${usd(s.balance)}</small>` : ''}</span></a>`;
}
const empty = (text, href, label) => h`<div class="empty"><p>${text}</p>${href ? h`<a class="btn primary" href="${href}">${label}</a>` : ''}</div>`;

function periodTotals(from, to) {
  const t = { count: 0, billed: 0, cost: 0, repo: 0, sueldo: 0, gastos: 0, capital: 0, jobs: [] };
  for (const j of [...S.orders, ...S.sales]) {
    const s = settleOf(j), when = dayKey(whenDone(j));
    if (!s.closed || when < from || when > to) continue;
    t.count++; t.billed += s.price; t.cost += s.cost; t.repo += s.reposicion;
    t.sueldo += s.dist.sueldo; t.gastos += s.dist.gastos; t.capital += s.dist.capital; t.jobs.push(j);
  }
  t.profit = t.billed - t.cost;
  return t;
}

function techHome(open) {
  const today = dayKey(Date.now()), done = jobsOf(me.id).filter(j => dayKey(whenDone(j)) === today);
  const pay = done.reduce((a, j) => a + settleOf(j).dist.sueldo, 0), mine = open.filter(o => o.techId === me.id);
  return h`<section class="hero"><h2>Tu pago de hoy, ${me.name}</h2><p class="big">${usd(pay)}</p>
      <p class="hint">${done.length} ${done.length === 1 ? 'trabajo' : 'trabajos'} hoy. Por reclamar en total: <b>${usd(owedTo(me.id))}</b></p></section>
    <div class="stats"><a href="#/ordenes"><b>${mine.length}</b><span>mis pendientes</span></a>
      <a href="#/ordenes"><b>${open.length}</b><span>en el taller</span></a>
      <a href="#/ordenes/listo"><b>${open.filter(o => o.status === 'listo').length}</b><span>listos</span></a></div>
    <div class="actions"><a class="btn primary" href="#/recibir">Recibir ${W.noun()}</a><a class="btn" href="#/venta">Vender accesorio</a></div>
    <h3>Pendientes en el taller</h3>
    ${open.length ? open.slice(0, 8).map(orderRow) : empty(`No hay ${W.nouns()} pendientes.`)}`;
}

function viewHome() {
  const today = dayKey(Date.now()), month = periodTotals(today.slice(0, 8) + '01', today);
  const open = S.orders.filter(isOpen).sort((a, b) => (a.dueDate || '9') > (b.dueDate || '9') ? 1 : -1);
  if (!isAdmin()) return techHome(open);
  const ready = open.filter(o => o.status === 'listo').length;
  const stock = Calc.stockMap(S.products, S.orders, S.sales);
  const low = S.products.filter(p => stock[p.id] <= p.min);
  const owed = debtors().reduce((a, j) => a + Calc.settle(j, S.cfg.weights).balance, 0);
  const needBackup = (S.orders.length || S.products.length) && Date.now() - S.cfg.lastBackup > 7 * 864e5;
  return h`
    ${!DB.persistent ? h`<p class="alert">Este navegador no está guardando datos. Ábrela en Chrome o Safari, sin modo incógnito.</p>` : ''}
    <section class="hero"><h2>Ganancia de este mes</h2><p class="big">${usd(month.profit)}</p>
      <p class="hint">${inBs(month.profit)} en ${month.count} ${month.count === 1 ? 'trabajo' : 'trabajos'}</p>
      ${splitBar(month, month.repo)}</section>
    <div class="stats">
      <a href="#/ordenes"><b>${open.length}</b><span>en el taller</span></a>
      <a href="#/ordenes/listo"><b>${ready}</b><span>${ready === 1 ? 'listo' : 'listos'}</span></a>
      <a href="#/dinero"><b>${usd(owed)}</b><span>por cobrar</span></a></div>
    ${low.length ? h`<a class="alert" href="#/inventario/bajo">${low.length} ${low.length === 1 ? 'artículo está' : 'artículos están'} por agotarse</a>` : ''}
    ${needBackup ? h`<a class="alert" href="#/ajustes">Haz un respaldo: tus datos viven solo en este teléfono</a>` : ''}
    <div class="actions"><a class="btn primary" href="#/recibir">Recibir ${W.noun()}</a><a class="btn" href="#/venta">Vender accesorio</a></div>
    <a class="btn wide" href="#/actividad">Ver actividad de todos</a>
    <h3>Pendientes en el taller</h3>
    ${open.length ? open.slice(0, 6).map(orderRow) : empty(`No hay ${W.nouns()} pendientes. Cuando llegue ${T().f ? 'la primera' : 'el primero'}, regístralo aquí.`)}`;
}

function viewOrders(filter) {
  const f = filter || 'taller';
  const tabs = [['taller', 'En taller'], ['listo', 'Listos'], ['entregado', 'Entregados'], ['todos', 'Todos']];
  const list = S.orders.filter(o => f === 'todos' || (f === 'taller' ? isOpen(o) : f === 'entregado' ? !isOpen(o) : o.status === f))
    .sort((a, b) => b.createdAt - a.createdAt);
  return h`<input class="search" type="search" placeholder="Buscar nombre, teléfono, placa o número" aria-label="Buscar" data-search>
    <nav class="tabs">${tabs.map(([k, t]) => h`<a href="#/ordenes/${k}" ${k === f ? raw('aria-current="page"') : ''}>${t}</a>`)}</nav>
    <div id="list">${list.length ? list.map(o => h`<div data-text="${[orderNo(o), clientOf(o).name, clientOf(o).phone, device(o), ...Object.values(o.device)].join(' ').toLowerCase()}">${orderRow(o)}</div>`)
      : empty(`No hay ${W.nouns()} en esta lista.`, '#/recibir', `Recibir ${W.noun()}`)}</div>`;
}

const checks = (name, all, on) => h`<div class="chips">${all.map(x => h`<label><input type="checkbox" name="${name}" value="${x}" ${on.includes(x) ? raw('checked') : ''}><span>${x}</span></label>`)}</div>`;

function viewIntake(id) {
  const o = id && S.orders.find(x => x.id === id);
  const d = o ? o.device : {}, c = o ? clientOf(o) : {};
  return h`<form id="intake" data-id="${o ? o.id : ''}" novalidate>
    ${isAdmin() ? select('Técnico que lo repara', 'tech', techs().map(u => [u.id, u.name]), o ? o.techId : (techs()[0] || {}).id) : ''}
    <h3>Cliente</h3>
    ${field('Nombre y apellido', 'cname', c.name || '', 'list="clientes" autocomplete="off" required')}
    <datalist id="clientes">${S.clients.map(x => h`<option value="${x.name}">${x.phone}</option>`)}</datalist>
    <div class="two">${field('Teléfono (WhatsApp)', 'cphone', c.phone || '', `type="tel" placeholder="${money_().phone}"`)}${field(money_().id, 'cedula', c.cedula || '', 'inputmode="numeric"')}</div>
    <h3>${cap(W.noun())}</h3>
    ${deviceFields(d)}
    <h3>Cómo llega</h3>
    ${checks('checks', T().faults, o ? o.checks : [])}
    ${area('Falla que reporta el cliente', 'fault', o ? o.fault : '', T().placeholder)}
    <h3>Deja con ${W.el()}</h3>${checks('access', T().access, o ? o.accessories : [])}
    <h3>Acuerdo</h3>
    <div class="two">${money('Presupuesto ' + cs(), 'estimate', o ? o.estimate : 0)}${field('Entrega estimada', 'due', o ? o.dueDate : '', 'type="date"')}</div>
    ${!o ? h`<div class="two">${money('Abono recibido', 'deposit', 0)}${select('Forma de pago', 'method', METHODS.map(m => [m, m]), METHODS[0])}</div>
      ${uses('bs') ? h`<p class="hint">Si el abono es en bolívares, escribe el monto en Bs.</p>` : ''}` : ''}
    <p class="err" role="alert"></p>
    <button class="btn primary wide">${o ? 'Guardar cambios' : 'Guardar y crear orden'}</button></form>`;
}

async function submitIntake(form) {
  const fd = new FormData(form), g = k => String(fd.get(k) || '').trim();
  const err = m => { $('.err', form).textContent = m; return false; };
  if (!g('cname')) return err('Falta el nombre del cliente.');
  const need = T().title.filter(k => !fieldOf(k).options);
  if (need.length && !need.some(k => g(k))) return err(`Escribe ${need.map(k => fieldOf(k).label.toLowerCase()).join(' o ')} ${W.del()}.`);
  const old = S.orders.find(x => x.id === form.dataset.id);
  let payment = null;
  if (!old && Calc.toCents(g('deposit')) > 0) {
    payment = makePayment(g('method'), Calc.toCents(g('deposit')));
    if (!payment) return err('Para recibir bolívares primero pon la tasa del día.');
  }
  const same = c => c.name.toLowerCase() === g('cname').toLowerCase();
  let client = (old && S.clients.find(c => c.id === old.clientId && same(c)))
    || S.clients.find(c => same(c) && (!g('cphone') || !c.phone || Calc.waPhone(c.phone) === Calc.waPhone(g('cphone'))));
  client = client ? { ...client } : { id: uid(), createdAt: Date.now() };
  Object.assign(client, { name: g('cname'), phone: g('cphone') || client.phone || '', cedula: g('cedula') || client.cedula || '' });
  await save('clients', client);
  const o = old ? { ...old } : { id: uid(), number: nextNumber(S.orders, S.cfg.nextOrder), serie: mySerie(), createdAt: Date.now(), status: 'recibido', parts: [], extras: [], payments: [], photos: [], work: '', priceCents: 0, warranty: S.cfg.warranty };
  Object.assign(o, {
    clientId: client.id, device: Object.fromEntries(T().fields.map(f => [f.k, f.upper ? g(f.k).toUpperCase() : g(f.k)])),
    checks: fd.getAll('checks'), accessories: fd.getAll('access'), fault: g('fault'), estimate: Calc.toCents(g('estimate')), dueDate: g('due'),
  });
  if (payment) o.payments = [payment];
  if (isAdmin()) {
    o.techId = g('tech');
    if (Calc.CLOSED.includes(o.status)) o.weights = [...weightsFor(o)];
  } else if (!old) o.techId = me.id;
  await save('orders', o);
  if (!old && !connected()) { S.cfg.nextOrder = o.number + 1; await saveCfg(); }
  location.hash = '#/orden/' + o.id;
  toast(old ? 'Cambios guardados' : 'Orden ' + orderNo(o) + ' creada');
}

function makePayment(method, amountCents) {
  const ves = isVes(method);
  if (ves && !rate()) return null;
  return { id: uid(), at: Date.now(), method, currency: ves ? 'VES' : 'USD', amount: amountCents, rate: rate(), usdCents: ves ? Calc.usdFromVes(amountCents, rate()) : amountCents };
}

function viewOrder(id) {
  const o = S.orders.find(x => x.id === id);
  if (!o) return empty('Esa orden ya no existe.', '#/ordenes', `Ver ${W.nouns()}`);
  const c = clientOf(o), s = settleOf(o), d = o.device, mine = o.techId === me.id;
  const warrantyEnd = o.deliveredAt && o.status === 'entregado' && o.warranty ? new Date(o.deliveredAt).setMonth(new Date(o.deliveredAt).getMonth() + o.warranty) : 0;
  return h`
    <section class="ticket st-${o.status}"><h2>${device(o)}</h2>
      <p>${orderNo(o)} recibido ${dtime(o.createdAt)}</p>
      <p><a href="#/cliente/${c.id}">${c.name}</a> ${c.phone}</p>
      <p>Técnico: <b>${techName(o.techId)}</b></p>
      ${!isAdmin() && !mine && isOpen(o) ? h`<button class="btn wide" data-act="take" data-id="${o.id}">Yo hago esta reparación</button>` : ''}
      <label class="f"><span>Estado</span><select data-status="${o.id}">${statusKeys().concat(statusKeys().includes(o.status) ? [] : [o.status]).map(k => [k, STATUS[k]]).map(([k, t]) => h`<option value="${k}" ${k === o.status ? raw('selected') : ''}>${t}</option>`)}</select></label>
      ${warrantyEnd ? h`<p class="hint">Garantía ${warrantyEnd > Date.now() ? 'vigente hasta el' : 'vencida el'} ${dt(warrantyEnd)}</p>` : ''}</section>
    <div class="actions"><button class="btn" data-act="wa" data-id="${o.id}">${icon('chat')} Avisar</button>
      <button class="btn" data-act="receipt" data-id="${o.id}">${icon('share')} Recibo</button>
      <a class="btn" href="#/editar/${o.id}">Editar</a></div>

    <h3>Trabajo realizado</h3>
    <button class="box" data-act="work" data-id="${o.id}">${o.work || 'Toca para anotar qué se le hizo'}</button>

    <h3>Inversión</h3>
    ${o.parts.map((p, i) => h`<div class="row"><span class="grow"><b>${p.name}</b><small>${p.qty} × ${usd(p.costCents)}</small></span><span class="num">${usd(p.qty * p.costCents)}</span>
      <button class="ico" data-act="delpart" data-id="${o.id}" data-i="${i}" aria-label="Quitar ${p.name}">${icon('trash')}</button></div>`)}
    ${o.extras.map((e, i) => h`<div class="row"><span class="grow"><b>${e.concept}</b><small>Costo extra</small></span><span class="num">${usd(e.costCents)}</span>
      <button class="ico" data-act="delextra" data-id="${o.id}" data-i="${i}" aria-label="Quitar ${e.concept}">${icon('trash')}</button></div>`)}
    <div class="actions"><button class="btn" data-act="part" data-id="${o.id}">Repuesto del inventario</button><button class="btn" data-act="extra" data-id="${o.id}">Otro costo</button></div>

    <h3>Cuánto se cobra</h3>
    <button class="box price ${s.price ? '' : 'vacio'}" data-act="price" data-id="${o.id}">${s.price ? usd(s.price) : 'Toca para poner el precio'}<small>${s.price ? inBs(s.price) : o.estimate ? 'Presupuesto ' + usd(o.estimate) : ''}</small></button>
    <div class="totals"><div><span>Invertido</span><b>${usd(s.cost)}</b></div>${isAdmin()
      ? h`<div><span>${s.price && s.profit < 0 ? 'Pérdida' : 'Ganancia'}</span><b class="${s.profit < 0 ? 'bad' : 'good'}">${s.price || o.status === 'entregado' ? usd(s.profit) : '—'}</b></div>`
      : mine ? h`<div><span>Tu parte</span><b class="good">${s.price ? usd(s.planned.sueldo) : '—'}</b>${s.price && s.closed && s.balance ? h`<small>Cobrada: ${usd(s.dist.sueldo)}</small>` : ''}</div>` : ''}</div>
    ${isAdmin() && s.price ? splitBar(s.planned, Math.min(s.cost, s.price)) : ''}

    <h3>Pagos</h3>
    ${o.payments.map((p, i) => h`<div class="row"><span class="grow"><b>${p.method}</b><small>${dtime(p.at)}${p.currency === 'VES' ? ` a tasa ${nf.format(p.rate)}` : ''}</small></span>
      <span class="num">${usd(p.usdCents)}${p.currency === 'VES' ? h`<small>${bs(p.amount)}</small>` : ''}</span>
      <button class="ico" data-act="delpay" data-id="${o.id}" data-i="${i}" aria-label="Borrar pago">${icon('trash')}</button></div>`)}
    <div class="totals"><div><span>Pagado</span><b>${usd(s.paid)}</b></div><div><span>Falta</span><b class="${s.balance ? 'bad' : ''}">${usd(s.balance)}</b>${s.balance ? h`<small>${inBs(s.balance)}</small>` : ''}</div></div>
    ${s.balance || (isOpen(o) && !s.price) ? h`<button class="btn wide" data-act="pay" data-id="${o.id}">${s.price ? 'Registrar pago' : 'Registrar abono'}</button>` : ''}
    ${s.closed && s.paid > s.price ? h`<p class="alert">Tienes que devolverle ${usd(s.paid - s.price)} al cliente. Cuando lo hagas, borra ese pago y anota solo lo que te quedaste.</p>` : ''}
    ${isOpen(o) ? h`<button class="btn primary wide" data-act="deliver" data-id="${o.id}">Entregar ${W.noun()}</button>` : ''}

    <h3>Fotos ${W.del()}</h3>
    <div class="photos" data-photos="${o.id}"></div>
    <label class="btn wide">${icon('camera')} Agregar foto<input type="file" accept="image/*" capture="environment" hidden data-photo="${o.id}"></label>

    <h3>Datos de recepción</h3>
    <dl class="info">${[['Falla', o.fault], ['Llega con', o.checks.join(', ')], ['Deja', o.accessories.join(', ') || 'Nada'], ...deviceInfo(d, true), ['Entrega estimada', niceDate(o.dueDate)]]
      .filter(x => x[1]).map(([k, v]) => h`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
    <div class="actions">${o.status === 'entregado' ? h`<button class="btn" data-act="regarantia" data-id="${o.id}">Reingresar por garantía</button>` : ''}
      ${isAdmin() ? h`<button class="btn danger" data-act="delorder" data-id="${o.id}">Borrar orden</button>` : ''}</div>`;
}

/* ---- Acciones de la orden ---- */
const getOrder = id => structuredClone(S.orders.find(x => x.id === id));
async function putOrder(o, msg) { await save('orders', o); render(); if (msg) toast(msg); }

async function setStatus(id, status) {
  const o = getOrder(id);
  if (status === 'entregado') { render(); return orderActions.deliver(id); }
  if (status === 'devuelto') { render(); return returnSheet(id); }
  o.status = status; delete o.deliveredAt; delete o.weights;
  await putOrder(o, 'Estado: ' + STATUS[status]);
}

function returnSheet(id) {
  const o = getOrder(id), paid = Calc.paid(o);
  sheet('Devuelto sin reparar', h`${money('¿Cuánto se cobra por la revisión? ' + cs(), 'price', 0)}<p class="hint">Déjalo en cero si no cobras. ${paid ? 'Ya te abonó ' + usd(paid) + '.' : ''} Si compraste algo que no usaste, quítalo antes de la inversión.</p>`,
    async d => {
      Object.assign(o, { status: 'devuelto', priceCents: Calc.toCents(d.price), deliveredAt: Date.now(), weights: [...weightsFor(o)] });
      await putOrder(o, 'Marcado como devuelto');
    }, 'Marcar devuelto');
}

function paymentFields(balance) {
  return h`${select('Forma de pago', 'method', METHODS.map(m => [m, m]), METHODS[0])}
    ${money('Monto', 'amount', balance)}<p class="hint" data-equiv></p>`;
}
function bindPayment(f, balance) {
  const m = f.elements.method, a = f.elements.amount, out = $('[data-equiv]', f);
  if (!Number.isFinite(balance)) balance = 0;
  const show = () => { const c = Calc.toCents(a.value); out.textContent = isVes(m.value) ? (rate() ? `Son ${usd(Calc.usdFromVes(c, rate()))} a tasa ${nf.format(rate())}` : 'Falta poner la tasa del día') : (rate() ? `Equivale a ${inBs(c)}` : ''); };
  m.onchange = () => { a.value = inputNum(isVes(m.value) && rate() ? Calc.vesFromUsd(balance, rate()) : balance); show(); };
  a.oninput = show; show();
}
function readPayment(d, f, balance) {
  const c = Calc.toCents(d.amount);
  if (c < 0) return fail(f, 'El monto no puede ser negativo.');
  if (!c) return null;
  const p = makePayment(d.method, c);
  if (!p) return fail(f, 'Primero pon la tasa del día.');
  if (p.currency === 'VES' && Math.abs(p.usdCents - balance) <= 1) p.usdCents = balance;
  if (p.usdCents > balance) return fail(f, `Es más de lo que falta (${usd(balance)}). Registra solo lo que entra y da el vuelto.`);
  return p;
}
function paySheet(job, store) {
  const st = Calc.settle(job, S.cfg.weights), bal = st.price || st.closed ? st.balance : Infinity; // sin precio todavía: abono libre
  sheet('Registrar pago', paymentFields(Number.isFinite(bal) ? bal : 0), async (d, f) => {
    const p = readPayment(d, f, bal);
    if (p === false) return false;
    if (!p) return fail(f, 'Escribe el monto.');
    const j = structuredClone(job); j.payments.push(p);
    await save(store, j); render(); toast('Pago registrado');
  }, 'Registrar pago', f => bindPayment(f, bal));
}
function deliverSheet(id) {
  const o = getOrder(id), s = Calc.settle(o, S.cfg.weights);
  if (!o.priceCents) return sheet(`Entregar ${W.noun()}`, h`<p>Antes de entregar, pon cuánto se cobra.</p>`, async () => { setTimeout(() => priceSheet(id), 0); }, 'Poner precio');
  sheet(`Entregar ${W.noun()}`, h`<div class="totals"><div><span>Total</span><b>${usd(s.price)}</b></div><div><span>Falta</span><b>${usd(s.balance)}</b></div></div>
    ${s.balance ? h`${paymentFields(s.balance)}<p class="hint">Si queda debiendo, pon un monto menor o cero.</p>` : ''}
    ${field('Meses de garantía', 'warranty', o.warranty, 'type="number" min="0" max="24"')}`,
    async (d, f) => {
      if (s.balance) { const p = readPayment(d, f, s.balance); if (p === false) return false; if (p) o.payments.push(p); }
      Object.assign(o, { status: 'entregado', deliveredAt: Date.now(), warranty: Number(d.warranty) || 0, weights: [...weightsFor(o)] });
      await putOrder(o, cap(W.noun()) + ' entregad' + W.a());
    }, 'Entregar', f => { if (s.balance) bindPayment(f, s.balance); });
}
function priceSheet(id) {
  const o = getOrder(id), cost = Calc.investment(o), mine = o.techId === me.id;
  sheet('Cuánto se cobra', h`${money('Precio total al cliente ' + cs(), 'price', o.priceCents || o.estimate)}<p class="hint">Mano de obra y repuestos juntos.</p><div data-live></div>`,
    async (d, f) => {
      const p = Calc.toCents(d.price);
      if (p < Calc.paid(o)) return fail(f, `Ya pagó ${usd(Calc.paid(o))}. El precio no puede ser menor.`);
      o.priceCents = p; await putOrder(o, 'Precio guardado');
    }, 'Guardar precio', f => {
      const show = () => { const p = Calc.toCents(f.elements.price.value);
        const parts = Calc.split(p - cost, o.weights || weightsFor(o));
        $('[data-live]', f).innerHTML = val(h`<p class="live">${inBs(p)}</p>${isAdmin() ? splitBar(parts, Math.min(cost, p))
          : mine ? h`<div class="totals"><div><span>Invertido</span><b>${usd(cost)}</b></div><div><span>Tu parte</span><b class="good">${usd(parts.sueldo)}</b></div></div>` : ''}`); };
      f.elements.price.oninput = show; show();
    });
}

const orderActions = {
  async take(id) { const o = getOrder(id); o.techId = me.id; await putOrder(o, 'Ahora esta reparación es tuya'); },
  price: id => priceSheet(id),
  deliver: id => deliverSheet(id),
  pay: id => paySheet(S.orders.find(x => x.id === id), 'orders'),
  work(id) {
    const o = getOrder(id);
    const quick = T().services;
    sheet('Qué se le hizo', h`<div class="chips">${quick.map(q => h`<button type="button" data-q="${q}">${q}</button>`)}</div>${area('Detalle', 'work', o.work)}`,
      async d => { o.work = d.work.trim(); await putOrder(o, 'Trabajo anotado'); }, 'Guardar',
      f => f.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { const t = f.elements.work; t.value = [t.value.trim(), b.dataset.q].filter(Boolean).join('\n'); }));
  },
  part(id) {
    const o = getOrder(id), stock = Calc.stockMap(S.products, S.orders, S.sales);
    const list = S.products.filter(p => stock[p.id] > 0).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) return sheet('Repuesto del inventario', h`<p>No tienes existencias. Agrega el repuesto en Inventario, o usa "Otro costo" si lo compraste solo para ${W.este()}.</p>`, async () => { location.hash = '#/inventario'; }, 'Ir a inventario');
    sheet('Repuesto del inventario', h`${select('Repuesto', 'pid', list.map(p => [p.id, `${p.name} (quedan ${stock[p.id]})`]), list[0].id)}${field('Cantidad', 'qty', 1, 'type="number" min="1"')}`,
      async (d, f) => {
        const p = S.products.find(x => x.id === d.pid), q = Math.floor(Number(d.qty));
        if (!(q > 0) || q > stock[p.id]) return fail(f, `Cantidad entre 1 y ${stock[p.id]}.`);
        o.parts.push({ id: uid(), productId: p.id, name: p.name, qty: q, costCents: p.costCents });
        await putOrder(o, 'Repuesto descontado del inventario');
      }, 'Agregar');
  },
  extra(id) {
    const o = getOrder(id);
    sheet('Otro costo', h`${field('En qué se gastó', 'concept', '', 'placeholder="Repuesto comprado, envío, insumos"')}${money('Costo ' + cs(), 'cost', 0)}`,
      async (d, f) => {
        if (!d.concept.trim() || Calc.toCents(d.cost) <= 0) return fail(f, 'Escribe el concepto y el costo.');
        o.extras.push({ id: uid(), concept: d.concept.trim(), costCents: Calc.toCents(d.cost) });
        await putOrder(o, 'Costo agregado');
      }, 'Agregar');
  },
  delpart(id, i) { const o = getOrder(id); confirmSheet('Quitar repuesto', `${o.parts[i].name} vuelve al inventario.`, 'Quitar', async () => { o.parts.splice(i, 1); await putOrder(o); }); },
  delextra(id, i) { const o = getOrder(id); confirmSheet('Quitar costo', o.extras[i].concept, 'Quitar', async () => { o.extras.splice(i, 1); await putOrder(o); }); },
  delpay(id, i) { const o = getOrder(id); confirmSheet('Borrar pago', `${o.payments[i].method} por ${usd(o.payments[i].usdCents)}`, 'Borrar', async () => { o.payments.splice(i, 1); await putOrder(o); }); },
  delorder(id) {
    const o = getOrder(id);
    confirmSheet('Borrar orden', `Se borra ${orderNo(o)} con sus pagos y ganancia. Los repuestos vuelven al inventario.`, 'Borrar orden', async () => {
      for (const p of o.photos) await DB.del('photos', p);
      await remove('orders', id); location.hash = '#/ordenes'; toast('Orden borrada');
    });
  },
  regarantia(id) {
    const o = getOrder(id);
    confirmSheet('Reingresar por garantía', 'Crea una orden nueva sin cobro. Lo que gastes en ella se descuenta del capital al entregarla.', 'Crear orden', async () => {
      const n = { ...o, id: uid(), number: nextNumber(S.orders, S.cfg.nextOrder), serie: mySerie(), createdAt: Date.now(), status: 'recibido', parts: [], extras: [], payments: [], photos: [], priceCents: 0, estimate: 0, dueDate: '', work: '', warranty: 0, warrantyOf: o.id, fault: 'Garantía de la orden ' + orderNo(o) };
      delete n.deliveredAt; delete n.weights;
      if (!connected()) { S.cfg.nextOrder = n.number + 1; await saveCfg(); }
      await save('orders', n); location.hash = '#/orden/' + n.id;
    });
  },
};
// Una orden de garantía se puede entregar sin precio
const _deliver = orderActions.deliver;
orderActions.deliver = id => {
  const o = getOrder(id);
  if (o.warrantyOf && !o.priceCents) return confirmSheet(`Entregar ${W.noun()}`, 'Entrega por garantía, sin cobro.', 'Entregar', async () => {
    Object.assign(o, { status: 'entregado', deliveredAt: Date.now(), weights: [...weightsFor(o)] }); await putOrder(o, cap(W.noun()) + ' entregad' + W.a());
  });
  _deliver(id);
};
