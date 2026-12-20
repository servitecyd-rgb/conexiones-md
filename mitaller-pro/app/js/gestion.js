/* Inventario, ventas, clientes, dinero, reportes y ajustes. */
'use strict';

const fundOptions = () => [['reposicion', fundName('reposicion')], ...activeFunds().map(f => [f.id, f.name]), ['', 'Dinero aparte o ya lo tenía']];
const stockNow = () => Calc.stockMap(S.products, S.orders, S.sales);

function viewInventory(filter) {
  const stock = stockNow(), low = filter === 'bajo';
  const list = S.products.filter(p => !low || stock[p.id] <= p.min).sort((a, b) => a.name.localeCompare(b.name));
  const value = S.products.reduce((a, p) => a + Math.max(0, stock[p.id]) * p.costCents, 0);
  return h`<input class="search" type="search" placeholder="Buscar repuesto o accesorio" aria-label="Buscar" data-search>
    <nav class="tabs"><a href="#/inventario" ${!low ? raw('aria-current="page"') : ''}>Todo</a><a href="#/inventario/bajo" ${low ? raw('aria-current="page"') : ''}>Por agotarse</a></nav>
    ${isAdmin() ? h`<p class="hint">Mercancía guardada a costo: <b>${usd(value)}</b></p>` : ''}
    <button class="btn primary wide" data-act="newprod">Agregar artículo</button>
    <div id="list">${list.length ? list.map(p => h`<a class="row" data-text="${(p.name + ' ' + p.category + ' ' + p.code).toLowerCase()}" href="#/producto/${p.id}">
      <span class="grow"><b>${p.name}</b><small>${p.category}. Costo ${usd(p.costCents)}${p.priceCents ? `, venta ${usd(p.priceCents)}` : ''}</small></span>
      <span class="num ${stock[p.id] <= p.min ? 'bad' : ''}">${stock[p.id]}<small>quedan</small></span></a>`)
      : empty(low ? 'Nada por agotarse.' : 'Tu inventario está vacío. Agrega los repuestos y accesorios que ya tienes.')}</div>`;
}

function productSheet(id) {
  const p = id ? S.products.find(x => x.id === id) : null;
  sheet(p ? 'Editar artículo' : 'Nuevo artículo', h`
    ${field('Nombre', 'name', p ? p.name : '', 'placeholder="Pantalla Samsung A14"')}
    ${select('Categoría', 'category', (p && !T().cats.includes(p.category) ? [p.category, ...T().cats] : T().cats).map(c => [c, c]), p ? p.category : T().cats[0])}
    ${field('Código (opcional)', 'code', p ? p.code : '')}
    <div class="two">${money('Costo por unidad ' + cs(), 'cost', p ? p.costCents : 0)}${money('Precio de venta ' + cs(), 'price', p ? p.priceCents : 0)}</div>
    <div class="two">${p ? '' : field('Cantidad', 'qty', 1, 'type="number" min="0"')}${field('Avisar cuando queden', 'min', p ? p.min : 1, 'type="number" min="0"')}</div>
    ${p ? '' : select('¿Con qué dinero se pagó?', 'fund', fundOptions(), '')}`,
    async (d, f) => {
      if (!d.name.trim()) return fail(f, 'Falta el nombre.');
      const n = p ? structuredClone(p) : { id: uid(), entries: [] };
      Object.assign(n, { name: d.name.trim(), category: d.category, code: d.code.trim(), costCents: Calc.toCents(d.cost), priceCents: Calc.toCents(d.price), min: Math.max(0, Math.floor(Number(d.min) || 0)) });
      if (!p) {
        const q = Math.max(0, Math.floor(Number(d.qty) || 0));
        if (q) await addStock(n, q, n.costCents, d.fund, false);
      }
      await save('products', n); render(); toast('Artículo guardado');
    });
}

async function addStock(p, qty, unit, fund, average = true) {
  if (average) p.costCents = Calc.avgCost(stockNow()[p.id] || 0, p.costCents, qty, unit);
  const e = { id: uid(), at: Date.now(), qty, unitCostCents: unit, type: 'compra', fund };
  p.entries.push(e);
  if (fund && unit) await save('movements', { id: uid(), at: e.at, fund, type: 'compra', amountCents: -qty * unit, concept: `Compra: ${qty} × ${p.name}`, entryId: e.id });
}

function viewProduct(id) {
  const p = S.products.find(x => x.id === id);
  if (!p) return empty('Ese artículo ya no existe.', '#/inventario', 'Ver inventario');
  const q = stockNow()[p.id];
  return h`<section class="ticket"><h2>${p.name}</h2><p>${p.category} ${p.code}</p>
      <div class="totals"><div><span>Quedan</span><b class="${q <= p.min ? 'bad' : ''}">${q}</b></div><div><span>Costo</span><b>${usd(p.costCents)}</b></div><div><span>Venta</span><b>${usd(p.priceCents)}</b><small>${inBs(p.priceCents)}</small></div></div></section>
    <div class="actions"><button class="btn primary" data-act="buy" data-id="${p.id}">Entró mercancía</button><button class="btn" data-act="adjust" data-id="${p.id}">Corregir conteo</button></div>
    <div class="actions"><button class="btn" data-act="editprod" data-id="${p.id}">Editar</button>${isAdmin() ? h`<button class="btn danger" data-act="delprod" data-id="${p.id}">Borrar</button>` : ''}</div>
    <h3>Entradas y ajustes</h3>
    ${[...p.entries].reverse().map(e => h`<div class="row"><span class="grow"><b>${e.type === 'compra' ? 'Entrada' : 'Ajuste'}</b><small>${dtime(e.at)}${e.note ? ' ' + e.note : ''}</small></span><span class="num">${e.qty > 0 ? '+' : ''}${e.qty}<small>${e.type === 'compra' ? usd(e.unitCostCents) + ' c/u' : ''}</small></span>${isAdmin() ? h`<button class="ico" data-act="delentry" data-id="${p.id}" data-i="${p.entries.indexOf(e)}" aria-label="Borrar registro">${icon('trash')}</button>` : ''}</div>`)}`;
}

/* ---- Venta directa ---- */
let cart = [];
function viewSale() {
  const stock = stockNow();
  const avail = S.products.filter(p => stock[p.id] > 0).sort((a, b) => a.name.localeCompare(b.name));
  const total = cart.reduce((a, i) => a + i.priceCents * i.qty, 0), cost = cart.reduce((a, i) => a + i.costCents * i.qty, 0);
  const recent = [...S.sales].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);
  return h`${cart.map((i, k) => h`<div class="row"><span class="grow"><b>${i.name}</b><small>${i.qty} × ${usd(i.priceCents)}</small></span><span class="num">${usd(i.qty * i.priceCents)}</span><button class="ico" data-act="uncart" data-i="${k}" aria-label="Quitar ${i.name}">${icon('trash')}</button></div>`)}
    ${cart.length ? h`<div class="totals"><div><span>Total</span><b>${usd(total)}</b><small>${inBs(total)}</small></div>${isAdmin() ? h`<div><span>Ganancia</span><b class="${total < cost ? 'bad' : 'good'}">${usd(total - cost)}</b></div>`
        : h`<div><span>Tu parte</span><b class="good">${usd(Calc.split(total - cost, weightsFor({ techId: me.id, items: cart }), Calc.partsOf({})).sueldo)}</b></div>`}</div>
      ${isAdmin() ? splitBar(Calc.split(total - cost, [0, 1, 1], Calc.partsOf({})), Math.min(cost, total)) : ''}<button class="btn primary wide" data-act="checkout">Cobrar</button>` : ''}
    <h3>Agregar artículo</h3>
    ${avail.length ? h`<input class="search" type="search" placeholder="Buscar" aria-label="Buscar" data-search><div id="list">${avail.map(p => h`<button class="row" data-act="addcart" data-id="${p.id}" data-text="${p.name.toLowerCase()}"><span class="grow"><b>${p.name}</b><small>Quedan ${stock[p.id]}</small></span><span class="num">${usd(p.priceCents)}</span></button>`)}</div>`
      : empty('No hay artículos con existencia.', '#/inventario', 'Ir a inventario')}
    ${recent.length ? h`<h3>Ventas recientes</h3>${recent.map(s => { const x = Calc.settle(s, S.cfg.weights); return h`<div class="row"><span class="grow"><b>${s.items.map(i => i.name).join(', ')}</b><small>${dtime(s.createdAt)}</small></span><span class="num">${usd(s.totalCents)}${x.balance ? h`<small class="bad">Debe ${usd(x.balance)}</small>` : ''}</span>
      ${x.balance ? h`<button class="btn small" data-act="paysale" data-id="${s.id}">Cobrar</button>` : ''}${isAdmin() ? h`<button class="ico" data-act="delsale" data-id="${s.id}" aria-label="Anular venta">${icon('trash')}</button>` : ''}</div>`; })}` : ''}`;
}

const gestionActions = {
  newprod: () => productSheet(), editprod: id => productSheet(id),
  buy(id) {
    const p = structuredClone(S.products.find(x => x.id === id));
    sheet('Entró mercancía', h`<div class="two">${field('Cantidad', 'qty', 1, 'type="number" min="1"')}${money('Costo por unidad ' + cs(), 'unit', p.costCents)}</div>${select('¿Con qué dinero se pagó?', 'fund', fundOptions(), 'reposicion')}`,
      async (d, f) => {
        const q = Math.floor(Number(d.qty));
        if (!(q > 0)) return fail(f, 'Escribe la cantidad.');
        await addStock(p, q, Calc.toCents(d.unit), d.fund); await save('products', p); render(); toast('Inventario actualizado');
      });
  },
  delentry(id, i) {
    confirmSheet('Borrar registro', 'Úsalo si lo anotaste mal. Se quita la cantidad y, si hubo pago desde un fondo, ese gasto.', 'Borrar', async () => {
      const p = structuredClone(S.products.find(x => x.id === id)), [e] = p.entries.splice(i, 1);
      for (const m of S.movements.filter(m => m.entryId === e.id)) await remove('movements', m.id);
      await save('products', p); render();
    });
  },
  adjust(id) {
    const p = structuredClone(S.products.find(x => x.id === id)), q = stockNow()[id];
    sheet('Corregir conteo', h`${field('¿Cuántos hay de verdad?', 'real', q, 'type="number" min="0"')}${field('Motivo', 'note', '', 'placeholder="Se dañó, conteo físico"')}`,
      async (d, f) => {
        const r = Number(d.real);
        if (d.real === '' || !(r >= 0) || !Number.isInteger(r)) return fail(f, 'Escribe un número entero.');
        if (r !== q) p.entries.push({ id: uid(), at: Date.now(), qty: r - q, type: 'ajuste', note: d.note.trim() });
        await save('products', p); render(); toast('Conteo corregido');
      });
  },
  delprod(id) {
    confirmSheet('Borrar artículo', 'Se quita del inventario. Las órdenes y ventas anteriores conservan su registro.', 'Borrar', async () => { await remove('products', id); location.hash = '#/inventario'; });
  },
  addcart(id) {
    const p = S.products.find(x => x.id === id), inCart = cart.filter(i => i.productId === id).reduce((a, i) => a + i.qty, 0), max = stockNow()[id] - inCart;
    if (max <= 0) return toast('Ya pusiste todos los que quedan');
    sheet(p.name, h`<div class="two">${field('Cantidad', 'qty', 1, 'type="number" min="1"')}${money('Precio c/u ' + cs(), 'price', p.priceCents)}</div>`,
      async (d, f) => {
        const q = Math.floor(Number(d.qty));
        if (!(q > 0) || q > max) return fail(f, `Cantidad entre 1 y ${max}.`);
        cart.push({ productId: id, name: p.name, qty: q, priceCents: Calc.toCents(d.price), costCents: p.costCents }); render();
      }, 'Agregar a la venta');
  },
  uncart(_, i) { cart.splice(i, 1); render(); },
  checkout() {
    const total = cart.reduce((a, i) => a + i.priceCents * i.qty, 0);
    sheet('Cobrar', h`<p class="big">${usd(total)} <small>${inBs(total)}</small></p>${paymentFields(total)}${field('Cliente (opcional)', 'client', '', 'autocomplete="off"')}`,
      async (d, f) => {
        const p = readPayment(d, f, total);
        if (p === false) return false;
        const sale = { id: uid(), number: nextNumber(S.sales, S.cfg.nextSale), serie: mySerie(), createdAt: Date.now(), items: cart, totalCents: total, payments: p ? [p] : [], clientName: d.client.trim(), techId: isAdmin() ? '' : me.id };
        freeze(sale);
        await save('sales', sale); if (!connected()) { S.cfg.nextSale = sale.number + 1; await saveCfg(); } cart = []; render(); toast('Venta registrada');
      }, 'Registrar venta', f => bindPayment(f, total));
  },
  paysale: id => paySheet(S.sales.find(x => x.id === id), 'sales'),
  delsale(id) { confirmSheet('Anular venta', 'Los artículos vuelven al inventario y se quita la ganancia.', 'Anular', async () => { await remove('sales', id); render(); }); },
  move(fund) { movementSheet(fund); },
  payhint() { toast('Usa el botón Pagar de cada técnico'); },
  paytech(id) {
    const u = userById(id), owed = owedTo(id);
    if (owed <= 0) return toast('No se le debe nada');
    sheet('Pagar a ' + u.name, h`<p class="hint">Se le debe ${usd(owed)} ${inBs(owed)}</p>${money('Monto ' + cs(), 'amount', owed)}${field('Nota', 'note', '', 'placeholder="Efectivo, pago móvil"')}`,
      async (d, f) => {
        const c = Calc.toCents(d.amount);
        if (c <= 0 || c > owed) return fail(f, `Escribe un monto entre 0,01 y ${usd(owed)}.`);
        await save('movements', { id: uid(), at: Date.now(), fund: 'sueldo', type: 'pago', userId: id, amountCents: -c, concept: `Pago a ${u.name}${d.note.trim() ? ', ' + d.note.trim() : ''}` });
        render(); toast('Pago anotado');
      }, 'Anotar pago');
  },
  delmove(id) { confirmSheet('Borrar movimiento', 'El saldo se recalcula.', 'Borrar', async () => {
    const m = S.movements.find(x => x.id === id);
    for (const x of S.movements.filter(x => x.id === id || (m.pair && x.pair === m.pair))) await remove('movements', x.id);
    render(); }); },
};

/* ---- Dinero ---- */
function viewMyPay() {
  const jobs = jobsOf(me.id).sort((a, b) => whenDone(b) - whenDone(a)).slice(0, 40);
  const today = dayKey(Date.now()), todayPay = jobs.filter(j => dayKey(whenDone(j)) === today).reduce((a, j) => a + settleOf(j).dist.sueldo, 0);
  const payments = S.movements.filter(m => m.fund === 'sueldo' && m.userId === me.id).sort((a, b) => b.at - a.at).slice(0, 20);
  return h`<section class="hero"><h2>Por reclamar</h2><p class="big">${usd(owedTo(me.id))}</p><p class="hint">${inBs(owedTo(me.id))}</p></section>
    <div class="totals"><div><span>Hoy ganaste</span><b>${usd(todayPay)}</b></div><div><span>Ya te pagaron</span><b>${usd(paidTo(me.id))}</b></div></div>
    <a class="btn wide" href="#/clientes">Clientes</a>
    <h3>Tus trabajos</h3>
    ${jobs.length ? jobs.map(j => { const s = settleOf(j); return h`<a class="row" href="${j.items ? '#/venta' : '#/orden/' + j.id}"><span class="grow"><b>${j.items ? j.items.map(i => i.name).join(', ') : device(j)}</b><small>${dt(whenDone(j))}. Cobro ${usd(s.price)}, inversión ${usd(s.cost)}</small></span><span class="num good">${usd(s.dist.sueldo)}${s.balance ? h`<small class="bad">Falta cobrar</small>` : ''}</span></a>`; }) : empty('Tus trabajos entregados aparecen aquí.')}
    ${payments.length ? h`<h3>Pagos que recibiste</h3>${payments.map(m => h`<div class="row"><span class="grow"><b>${m.concept}</b><small>${dtime(m.at)}</small></span><span class="num">${usd(-m.amountCents)}</span></div>`)}` : ''}`;
}

/* Resumen de un técnico, solo para el administrador: lo que gana él y lo que sus trabajos dejan al negocio */
function viewTech(id) {
  const u = userById(id);
  if (!u || u.role !== 'tecnico') return empty('Ese técnico ya no existe.', '#/dinero', 'Ver dinero');
  const today = dayKey(Date.now());
  period = period || { from: today.slice(0, 8) + '01', to: today };
  const add = (t, j) => { const s = settleOf(j); t.n++; t.billed += s.price; t.cost += s.cost; t.repo += s.reposicion; addDist(t.dist, s.dist); return t; };
  const zero = () => ({ n: 0, billed: 0, cost: 0, repo: 0, dist: { sueldo: 0 } });
  const others = dist => distKeys(dist).map(k => `${fundName(k)} ${usd(dist[k])}`).join(', ');
  const jobs = jobsOf(id).filter(j => dayKey(whenDone(j)) >= period.from && dayKey(whenDone(j)) <= period.to).sort((a, b) => whenDone(b) - whenDone(a));
  const total = jobs.reduce(add, zero()), days = new Map();
  for (const j of jobs) { const k = dayKey(whenDone(j)); if (!days.has(k)) days.set(k, { ...zero(), at: whenDone(j) }); add(days.get(k), j); }
  const pct = v => nf.format(v).replace(/,00$/, '') + '%';
  const count = n => n + (n === 1 ? ' trabajo' : ' trabajos');
  return h`<section class="hero"><h2>A ${u.name} se le debe</h2><p class="big">${usd(owedTo(id))}</p><p class="hint">Ha ganado ${usd(earned(id))} y se le ha pagado ${usd(paidTo(id))}.</p></section>
    <button class="btn primary wide" data-act="paytech" data-id="${id}">Pagar a ${u.name}</button>
    <p class="hint">Su condición: ${pct(techPct(u))} para él. El resto va a ${fundsSummary() || 'capital'}.</p>
    <div class="actions"><button class="btn small" data-range="0">Hoy</button><button class="btn small" data-range="6">7 días</button><button class="btn small" data-range="mes">Este mes</button><button class="btn small" data-range="todo">Todo</button></div>
    <div class="two">${field('Desde', 'from', period.from, 'type="date" data-period')}${field('Hasta', 'to', period.to, 'type="date" data-period')}</div>
    <div class="totals"><div><span>Facturado</span><b>${usd(total.billed)}</b></div><div><span>Invertido</span><b>${usd(total.cost)}</b></div><div><span>Ganancia</span><b>${usd(total.billed - total.cost)}</b></div></div>
    ${splitBar(total.dist, total.repo, 'Pago de ' + u.name)}
    <p class="hint">${count(total.n)} en estas fechas. El reparto cuenta solo lo ya cobrado.</p>
    ${jobs.length ? h`<h3>Por día</h3>${[...days.values()].map(d => h`<div class="row day"><span class="grow"><b>${dt(d.at)}</b><small>${count(d.n)}. ${others(d.dist)}</small></span><span class="num good">${usd(d.dist.sueldo)}<small>su pago</small></span></div>`)}
      <h3>Cada trabajo</h3>${jobs.map(j => { const s = settleOf(j); return h`<a class="row" href="${j.items ? '#/venta' : '#/orden/' + j.id}"><span class="grow"><b>${j.items ? j.items.map(i => i.name).join(', ') : device(j)}</b><small>Cobro ${usd(s.price)}, inversión ${usd(s.cost)}</small><small>${others(s.dist)}</small></span><span class="num good">${usd(s.dist.sueldo)}${s.balance ? h`<small class="bad">Falta cobrar</small>` : ''}</span></a>`; })}`
      : empty('No hay trabajos entregados en estas fechas.')}`;
}

let activityUser = '';
function viewActivity() {
  const list = S.log.filter(e => !activityUser || e.userId === activityUser).sort((a, b) => b.at - a.at).slice(0, 200);
  return h`${select('Ver la actividad de', 'who', [['', 'Todos'], ...S.users.map(u => [u.id, u.name])], activityUser)}
    ${list.length ? list.map(e => h`<div class="row"><span class="grow"><span class="${/BORRÓ|QUITÓ|ANULÓ/.test(e.text) ? 'bad' : ''}">${e.text}</span><small>${e.by}, ${dtime(e.at)}</small></span></div>`) : empty('Todavía no hay actividad.')}`;
}

function viewMoney() {
  if (!isAdmin()) return viewMyPay();
  const f = Calc.funds(S.orders, S.sales, S.movements, S.cfg.weights);
  const moves = [...S.movements].sort((a, b) => b.at - a.at).slice(0, 40), owed = debtors();
  const keys = ['sueldo', ...new Set([...activeFunds().map(x => x.id), ...Object.keys(f).filter(k => f[k] && !['sueldo', 'reposicion', 'abonos', 'total'].includes(k))]), 'reposicion'];
  const card = k => h`<button class="fund ${fundClass(k)}" data-act="${k === 'sueldo' ? 'payhint' : 'move'}" data-id="${k}"><span>${fundName(k)}</span><b class="${f[k] < 0 ? 'bad' : ''}">${usd(f[k])}</b><small>${inBs(f[k])}</small></button>`;
  return h`<section class="hero"><h2>Dinero que debes tener</h2><p class="big">${usd(f.total)}</p><p class="hint">${inBs(f.total)}</p></section>
    <div class="funds">${keys.map(card)}</div>
    ${f.abonos ? h`<p class="hint">Además hay ${usd(f.abonos)} en abonos de ${W.nouns()} sin entregar. Se reparten al entregar.</p>` : ''}
    <p class="hint">Toca un apartado para anotar un retiro, un gasto o un aporte.</p>
    <button class="btn wide" data-act="funds">Cambiar apartados y porcentajes</button>
    <h3>Pago de cada trabajador</h3><p class="hint">Toca un nombre para ver su resumen.</p>
    ${S.users.filter(u => u.role === 'tecnico').map(u => h`<div class="row"><a class="grow tech" href="#/tecnico/${u.id}"><b>${u.name}</b><small>Ver resumen. Ganado ${usd(earned(u.id))}</small></a><span class="num">${usd(owedTo(u.id))}<small>se le debe</small></span><button class="btn small" data-act="paytech" data-id="${u.id}">Pagar</button></div>`)}
    <div class="actions"><a class="btn" href="#/reportes">Reportes</a><a class="btn" href="#/clientes">Clientes</a><a class="btn" href="#/actividad">Actividad</a></div>
    ${owed.length ? h`<h3>Por cobrar</h3>${owed.map(j => j.items
      ? h`<a class="row" href="#/venta"><span class="grow"><b>${j.clientName || 'Venta sin nombre'}</b><small>${j.items.map(i => i.name).join(', ')}</small></span><span class="num bad">${usd(Calc.settle(j, S.cfg.weights).balance)}</span></a>`
      : orderRow(j))}` : ''}
    <h3>Movimientos</h3>
    ${moves.length ? moves.map(m => h`<div class="row"><span class="grow"><b>${m.concept}</b><small>${fundName(m.fund)}, ${dtime(m.at)}</small></span><span class="num ${m.amountCents < 0 ? 'bad' : 'good'}">${usd(m.amountCents)}</span>
      <button class="ico" data-act="delmove" data-id="${m.id}" aria-label="Borrar movimiento" ${m.type === 'compra' ? raw('hidden') : ''}>${icon('trash')}</button></div>`) : empty('Aquí aparecen tus retiros, gastos, compras y aportes.')}`;
}
function movementSheet(fund) {
  const bal = Calc.funds(S.orders, S.sales, S.movements, S.cfg.weights)[fund];
  sheet(fundName(fund), h`<p class="hint">Disponible: ${usd(bal)}</p>
    ${select('Qué pasó', 'type', [['salida', 'Salió dinero (gasto o retiro)'], ['aporte', 'Entró dinero (aporte)'], ['traspaso', 'Pasar a otro fondo']], 'salida')}
    ${money('Monto ' + cs(), 'amount', 0)}${field('Concepto', 'concept', '', 'placeholder="Alquiler, luz, herramienta"')}
    ${select('Si es un traspaso, hacia', 'to', [...activeFunds().map(x => [x.id, x.name]), ['reposicion', fundName('reposicion')]].filter(([k]) => k !== fund), fund === 'capital' ? (activeFunds().find(x => x.id !== 'capital') || { id: 'reposicion' }).id : 'capital')}`,
    async (d, f) => {
      const c = Calc.toCents(d.amount);
      if (c <= 0) return fail(f, 'Escribe el monto.');
      if (d.type !== 'aporte' && c > bal) return fail(f, `En este fondo solo hay ${usd(bal)}.`);
      const concept = d.concept.trim() || (d.type === 'aporte' ? 'Aporte' : d.type === 'traspaso' ? 'Traspaso' : 'Retiro');
      const at = Date.now(), pair = d.type === 'traspaso' ? uid() : undefined;
      await save('movements', { id: uid(), at, fund, type: d.type, amountCents: d.type === 'aporte' ? c : -c, concept, pair });
      if (d.type === 'traspaso') await save('movements', { id: uid(), at, fund: d.to, type: d.type, amountCents: c, concept, pair });
      render(); toast('Movimiento anotado');
    });
}

/* ---- Clientes ---- */
function viewClients() {
  const list = [...S.clients].sort((a, b) => a.name.localeCompare(b.name));
  return h`<input class="search" type="search" placeholder="Buscar cliente" aria-label="Buscar" data-search><div id="list">${list.length ? list.map(c => h`<a class="row" href="#/cliente/${c.id}" data-text="${(c.name + ' ' + c.phone + ' ' + c.cedula).toLowerCase()}"><span class="grow"><b>${c.name}</b><small>${c.phone}</small></span><span class="num">${S.orders.filter(o => o.clientId === c.id).length}<small>${W.nouns()}</small></span></a>`) : empty(`Los clientes se guardan solos al recibir ${W.un()}.`)}</div>`;
}
function viewClient(id) {
  const c = S.clients.find(x => x.id === id);
  if (!c) return empty('Ese cliente no existe.', '#/clientes', 'Ver clientes');
  return h`<section class="ticket"><h2>${c.name}</h2><p>${c.phone}${c.cedula ? `, C.I. ${c.cedula}` : ''}</p></section>
    ${c.phone ? h`<a class="btn wide" target="_blank" rel="noopener" href="https://wa.me/${Calc.waPhone(c.phone)}">${icon('chat')} Escribir por WhatsApp</a>` : ''}
    <h3>Historial</h3>${S.orders.filter(o => o.clientId === id).sort((a, b) => b.createdAt - a.createdAt).map(orderRow)}`;
}

/* ---- Reportes ---- */
let period = null;
function viewReports() {
  const today = dayKey(Date.now());
  period = period || { from: today.slice(0, 8) + '01', to: today };
  const t = periodTotals(period.from, period.to);
  const byWork = {};
  t.jobs.forEach(j => String(j.items ? 'Venta de accesorios' : j.work || 'Sin detalle').split('\n').filter(Boolean).forEach(w => byWork[w] = (byWork[w] || 0) + 1));
  return h`<div class="actions"><button class="btn small" data-range="0">Hoy</button><button class="btn small" data-range="6">7 días</button><button class="btn small" data-range="mes">Este mes</button><button class="btn small" data-range="todo">Todo</button></div>
    <div class="two">${field('Desde', 'from', period.from, 'type="date" data-period')}${field('Hasta', 'to', period.to, 'type="date" data-period')}</div>
    <div class="totals"><div><span>Facturado</span><b>${usd(t.billed)}</b></div><div><span>Invertido</span><b>${usd(t.cost)}</b></div><div><span>Ganancia</span><b class="${t.profit < 0 ? 'bad' : 'good'}">${usd(t.profit)}</b></div></div>
    ${splitBar(t.dist, t.repo)}
    <p class="hint">${t.count} trabajos entregados y ventas. El reparto cuenta solo lo ya cobrado.</p>
    ${Object.keys(byWork).length ? h`<h3>Lo que más se hizo</h3>${Object.entries(byWork).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w, n]) => h`<div class="row"><span class="grow">${w}</span><span class="num">${n}</span></div>`)}` : ''}
    <button class="btn wide" data-act="csv">Descargar para Excel</button>`;
}
function exportCsv() {
  const t = periodTotals(period.from, period.to);
  const q = v => '"' + String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
  const n = c => (c / 100).toFixed(2).replace('.', ',');
  const keys = distKeys(t.dist);
  const rows = [['Fecha', 'Número', 'Cliente', 'Equipo o venta', 'Trabajo', 'Cobrado', 'Inversión', 'Ganancia', fundName('sueldo'), ...keys.map(fundName), 'Falta por cobrar', 'Técnico'].map(q)];
  t.jobs.forEach(j => {
    const s = settleOf(j);
    rows.push([q(dayKey(j.items ? j.createdAt : j.deliveredAt)), q((j.items ? 'V' : '') + orderNo(j)), q(j.items ? j.clientName : clientOf(j).name), q(j.items ? j.items.map(i => i.name).join(', ') : device(j)), q(j.work || ''), n(s.price), n(s.cost), n(s.profit), n(s.dist.sueldo), ...keys.map(k => n(s.dist[k] || 0)), n(s.balance), q(j.techId ? techName(j.techId) : '')]);
  });
  shareFile(new File(['﻿' + rows.map(r => r.join(';')).join('\r\n')], `taller-${period.from}-a-${period.to}.csv`, { type: 'text/csv' }));
}

async function shareFile(file) {
  if (window.Android) {
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    return Android.share(file.name, file.type || 'application/octet-stream', url.slice(url.indexOf(',') + 1));
  }
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}
