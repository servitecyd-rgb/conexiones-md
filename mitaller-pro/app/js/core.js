/* Estado, utilidades de pantalla y tasas. */
'use strict';
const S = { orders: [], products: [], sales: [], clients: [], movements: [], users: [], log: [], cfg: null };
const DEFAULT_CFG = {
  id: 'cfg', name: 'Mi taller', address: '', phone: '',
  hours: '', weights: [1, 1, 1], warranty: 1, template: 'celulares', money: 'cop', color: 'naranja', logo: '', setupDone: false,
  funds: [{ id: 'gastos', name: 'Gastos varios', pct: 50 }, { id: 'capital', name: 'Capital del negocio', pct: 50 }], payName: '',
  rateRef: 'usd', usd: 0, eur: 0, rateDate: '', fetchedAt: 0, manual: 0, pin: '', lastBackup: 0, theme: 'oscuro', nextOrder: 1, nextSale: 1,
};
const FUND_NAME = { sueldo: 'Pago de trabajadores', gastos: 'Gastos varios', capital: 'Capital del negocio', reposicion: 'Reposición de inversión' };
/* Apartados: los define el administrador (nombre y %). 'capital' siempre está; borrar uno lo apaga (off) para no perder su historia. */
const allFunds = () => (S.cfg.funds && S.cfg.funds.length ? S.cfg.funds : DEFAULT_CFG.funds);
const activeFunds = () => allFunds().filter(x => !x.off);
const applyParts = () => Calc.setParts(activeFunds().map(x => [x.id, x.pct]));
function fundName(k) {
  if (k === 'sueldo') return S.cfg.payName || FUND_NAME.sueldo;
  const x = allFunds().find(f => f.id === k);
  return x ? x.name : FUND_NAME[k] || 'Apartado borrado';
}
const fundClass = k => ['sueldo', 'gastos', 'capital', 'reposicion'].includes(k) ? 'c-' + k : 'c-x' + (Math.max(0, allFunds().findIndex(f => f.id === k)) % 4);
// Apartados que se muestran de un reparto: los activos con % y cualquiera que tenga dinero
const distKeys = dist => [...new Set([...allFunds().map(f => f.id), ...Object.keys(dist)])]
  .filter(k => k !== 'sueldo' && (dist[k] || activeFunds().some(f => f.id === k && f.pct > 0)));
const addDist = (to, dist) => { for (const [k, v] of Object.entries(dist)) to[k] = (to[k] || 0) + v; return to; };
const fundsSummary = () => activeFunds().filter(f => f.pct > 0).map(f => `${f.name} ${String(f.pct).replace('.', ',')}%`).join(', ');

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const $ = (s, el) => (el || document).querySelector(s);

// Plantillas con escape automático
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = s => new Raw(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join('') : (v == null || v === false) ? '' : esc(v);
const h = (str, ...vals) => new Raw(str.reduce((a, s, i) => a + s + (i < vals.length ? val(vals[i]) : ''), ''));

const nf = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = c => (c < 0 ? '−' : '') + cs() + mf.format(Math.abs(c) / 100);
const bs = c => (c < 0 ? '−' : '') + 'Bs ' + nf.format(Math.abs(c) / 100);
const inputNum = c => c ? (money_().dec ? (c / 100).toFixed(2) : String(Math.round(c / 100))) : '';
const rate = () => !S.cfg || !uses('bs') ? 0 : S.cfg.rateRef === 'manual' ? S.cfg.manual : S.cfg[S.cfg.rateRef] || 0;
const inBs = c => rate() ? bs(Calc.vesFromUsd(c, rate())) : '';
const dt = t => new Date(t).toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' });
const dtime = t => new Date(t).toLocaleString('es-VE', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const ICONS = {
  home: '<path d="M3 11 12 3l9 8M5 9.5V21h5v-6h4v6h5V9.5"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  box: '<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/>',
  money: '<rect x="2" y="6" width="20" height="13" rx="2"/><circle cx="12" cy="12.5" r="3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/>',
  back: '<path d="m15 4-8 8 8 8"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>',
  car: '<path d="M5 16v-5l2-5h10l2 5v5M3 16h18M7 16v2M17 16v2M5 11h14"/><circle cx="8" cy="13.5" r=".6"/><circle cx="16" cy="13.5" r=".6"/>',
  moto: '<circle cx="6" cy="16" r="3"/><circle cx="18" cy="16" r="3"/><path d="M6 16l4-7h4l4 7M10 9H8M14 9l2-3h2"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-8h5l3 8M10 8l3 8M9 6h3"/>',
  fridge: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M6 10h12M9 5v2M9 13v3"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.300-6.300a4 4 0 0 0 5.400-5.400l-2.600 2.600-2.400-.6-.6-2.400z"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3 21l1.9-5.6A8.5 8.5 0 1 1 21 11.5z"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  share: '<path d="M12 15V3M7 8l5-5 5 5M5 13v8h14v-8"/>',
};
const icon = n => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`);

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2600);
}

/* Hoja inferior para formularios. onSave devuelve false para dejarla abierta. */
function sheet(title, body, onSave, saveLabel = 'Guardar', onReady) {
  const d = $('#sheet');
  d.dataset.k = '';
  d.innerHTML = val(h`<form novalidate><header><h2>${title}</h2><button type="button" class="link" data-close>Cerrar</button></header>
    <div class="sheet-body">${body}<p class="err" role="alert"></p></div>
    ${onSave ? h`<footer><button class="btn primary">${saveLabel}</button></footer>` : ''}</form>`);
  const f = d.firstElementChild;
  let busy = false;
  f.addEventListener('click', e => { if (e.target.closest('[data-close]')) d.close(); });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy || !onSave) return;
    busy = true;
    try {
      const data = Object.fromEntries(new FormData(f));
      if (await onSave(data, f) !== false) d.close();
    } catch (err) { $('.err', f).textContent = 'No se pudo guardar: ' + (err && err.message || err); }
    busy = false;
  });
  if (!d.open) d.showModal();
  if (onReady) onReady(f);
}
const fail = (f, msg) => { $('.err', f).textContent = msg; return false; };
function confirmSheet(title, text, label, action) {
  sheet(title, h`<p>${text}</p>`, async () => { await action(); }, label);
}

const field = (label, name, value = '', attrs = '') => h`<label class="f"><span>${label}</span><input name="${name}" value="${value}" ${raw(attrs)}></label>`;
const money = (label, name, cents, extra = '') => field(label, name, inputNum(cents), `inputmode="${money_().dec ? 'decimal' : 'numeric'}" autocomplete="off" ` + extra);
const select = (label, name, options, current) => h`<label class="f"><span>${label}</span><select name="${name}">${options.map(([v, t]) =>
  h`<option value="${v}" ${v === current ? raw('selected') : ''}>${t}</option>`)}</select></label>`;
const area = (label, name, value = '', ph = '') => h`<label class="f"><span>${label}</span><textarea name="${name}" rows="3" placeholder="${ph}">${value}</textarea></label>`;

// Con la prueba vencida no se guarda nada nuevo (salvo ajustes, PIN y actividad)
const assertOpen = store => { if (blocked() && !['kv', 'log', 'users'].includes(store)) throw new Error('la prueba gratis terminó. Activa la app para seguir anotando'); };
async function save(store, obj) {
  assertOpen(store);
  await DB.put(store, obj);
  if (store === 'kv') return;
  const list = S[store], i = list.findIndex(x => x.id === obj.id), before = list[i];
  if (i < 0) list.push(obj); else list[i] = obj;
  for (const text of describe(store, before, obj)) await record(text);
}
async function remove(store, id) {
  assertOpen(store);
  const before = S[store].find(x => x.id === id);
  await DB.del(store, id); S[store] = S[store].filter(x => x.id !== id);
  for (const text of describe(store, before, null)) await record(text);
}
const saveCfg = () => save('kv', S.cfg);

/* Dentro de la APK la consulta la hace Android; en el navegador, fetch. */
const waiting = {};
window.netReply = (id, body) => { if (waiting[id]) waiting[id](body); };
async function getJson(url) {
  if (window.Android) {
    const body = await new Promise(res => {
      const id = uid(), t = setTimeout(() => res(''), 12000);
      waiting[id] = b => { clearTimeout(t); delete waiting[id]; res(b); };
      Android.get(url, id);
    });
    return JSON.parse(body);
  }
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

/* Tasa BCV (servicio público DolarApi, que publica la tasa oficial) */
async function fetchRates(force) {
  const c = S.cfg;
  if (!uses('bs')) return false;
  if (!force && Date.now() - c.fetchedAt < 3600e3) return true;
  try {
    const get = async path => {
      const j = await getJson('https://ve.dolarapi.com/v1/' + path);
      if (!(j.promedio > 0)) throw new Error('sin dato');
      return j;
    };
    const [d, e] = await Promise.all([get('dolares/oficial'), get('euros/oficial')]);
    Object.assign(c, { usd: d.promedio, eur: e.promedio, rateDate: String(d.fechaActualizacion).slice(0, 10), fetchedAt: Date.now() });
    await saveCfg();
    return true;
  } catch (err) { return false; }
}
const rateLabel = () => !rate() ? 'Poner tasa' : (S.cfg.rateRef === 'manual' ? 'Manual ' : S.cfg.rateRef === 'eur' ? 'BCV € ' : 'BCV $ ') + nf.format(rate());
const niceDate = k => k ? k.split('-').reverse().join('/') : '';

function rateSheet() {
  const c = S.cfg;
  sheet('Tasa del día', h`
    <div class="rates"><div><small>Dólar BCV</small><b>${c.usd ? nf.format(c.usd) : 'Sin dato'}</b></div>
    <div><small>Euro BCV</small><b>${c.eur ? nf.format(c.eur) : 'Sin dato'}</b></div></div>
    <p class="hint">${c.fetchedAt ? `Fecha valor ${niceDate(c.rateDate)}. Consultada ${dtime(c.fetchedAt)}.` : 'Todavía no se ha consultado.'}</p>
    <button type="button" class="btn" id="upd">Actualizar desde el BCV</button>
    ${select('Tasa que usa la app', 'rateRef', [['usd', 'Dólar BCV (automática)'], ['eur', 'Euro BCV (automática)'], ['manual', 'La que yo escriba']], c.rateRef)}
    ${field('Tasa manual (Bs por 1 $)', 'manual', c.manual || '', 'inputmode="decimal"')}`,
    async (d, f) => {
      const m = Number(String(d.manual).replace(',', '.')) || 0;
      if (d.rateRef === 'manual' && m <= 0) return fail(f, 'Escribe la tasa manual.');
      c.rateRef = d.rateRef; c.manual = m; await saveCfg(); render();
    }, 'Guardar', f => {
      $('#upd', f).onclick = async ev => {
        ev.target.textContent = 'Consultando…';
        const ok = await fetchRates(true);
        render(); rateSheet();
        $('.err', $('#sheet')).textContent = ok ? 'Tasa actualizada.' : 'No se pudo consultar. Puedes escribir la tasa manual.';
      };
    });
}

/* ---- Usuarios ---- */
let me = null;
const isAdmin = () => !!me && me.role === 'admin';
const userById = id => S.users.find(u => u.id === id);
const techs = () => S.users.filter(u => u.role === 'tecnico' && u.active !== false);
const techName = id => (userById(id) || { name: 'Sin asignar' }).name;
/* [técnico, gastos, capital]. En ventas, quien no gana por ventas deja todo al local. */
function weightsFor(job) {
  const u = userById(job.techId);
  if (!u || u.role !== 'tecnico') return job.items ? [0, 1, 1] : S.cfg.weights;
  return job.items && !u.sales ? [0, 1, 1] : u.weights;
}
// % de la ganancia que se lleva el trabajador
const techPct = u => { const w = u.weights || [1, 1, 1], t = w[0] + w[1] + w[2] || 1; return Math.round(w[0] / t * 10000) / 100; };
const settleOf = job => Calc.settle(job, job.weights || weightsFor(job));
// Al entregar se congela el reparto: la parte del técnico y los apartados de ese momento
function freeze(job) {
  job.weights = [...weightsFor(job)];
  job.shares = activeFunds().map(f => [f.id, f.pct]);
}
const unfreeze = job => { delete job.weights; delete job.shares; };
const myShare = job => { const s = settleOf(job); return s.closed ? s.dist.sueldo : s.planned.sueldo; };
const whenDone = j => (j.items ? j.createdAt : j.deliveredAt) || 0;
const jobsOf = id => [...S.orders, ...S.sales].filter(j => j.techId === id && Calc.isClosed(j));
const earned = id => jobsOf(id).reduce((a, j) => a + settleOf(j).dist.sueldo, 0);
const paidTo = id => -S.movements.filter(m => m.fund === 'sueldo' && m.userId === id).reduce((a, m) => a + m.amountCents, 0);
const owedTo = id => earned(id) - paidTo(id);

const mySerie = () => (connected() && me && me.serie) || '';
function nextNumber(list, floor) {
  const serie = mySerie();
  return Math.max(connected() ? 1 : floor, ...list.filter(x => (x.serie || '') === serie).map(x => x.number + 1));
}
const orderNo = o => '#' + (o.serie || '') + String(o.number).padStart(4, '0');

/* ---- Registro de actividad: quién agregó, cambió o borró ---- */
async function record(text) {
  const entry = { id: uid(), at: Date.now(), userId: me ? me.id : '', by: me ? me.name : 'Sistema', text };
  await DB.put('log', entry); S.log.push(entry);
}
function describe(store, a, b) {
  const out = [], no = orderNo;
  const ids = list => (list || []).map(x => x.id);
  if (store === 'orders') {
    if (!a) return b ? [`Recibió ${W.el()} ${no(b)} (${deviceName(b.device)})`] : [];
    if (!b) return [`BORRÓ la orden ${no(a)} de ${usd(a.priceCents || 0)}`];
    const n = no(b);
    if (a.status !== b.status) out.push(`Cambió ${n} a "${STATUS[b.status]}"`);
    if (a.priceCents !== b.priceCents) out.push(`Precio de ${n}: ${usd(a.priceCents)} → ${usd(b.priceCents)}`);
    if (a.work !== b.work) out.push(`Anotó trabajo en ${n}: ${b.work.replace(/\n/g, ', ') || '(vacío)'}`);
    if (a.techId !== b.techId) out.push(`${n} pasó a ${techName(b.techId)}`);
    for (const [k, label, name] of [['parts', 'repuesto', x => `${x.qty} × ${x.name}`], ['extras', 'costo', x => `${x.concept} ${usd(x.costCents)}`]]) {
      const key = x => JSON.stringify(x), old = (a[k] || []).map(key), now = (b[k] || []).map(key);
      (b[k] || []).filter(x => !old.includes(key(x))).forEach(x => out.push(`Agregó ${label} en ${n}: ${name(x)}`));
      (a[k] || []).filter(x => !now.includes(key(x))).forEach(x => out.push(`QUITÓ ${label} en ${n}: ${name(x)}`));
    }
    b.payments.filter(p => !ids(a.payments).includes(p.id)).forEach(p => out.push(`Cobró ${usd(p.usdCents)} en ${n} (${p.method})`));
    a.payments.filter(p => !ids(b.payments).includes(p.id)).forEach(p => out.push(`BORRÓ un pago de ${usd(p.usdCents)} en ${n}`));
    const data = o => JSON.stringify([o.clientId, o.device, o.fault, o.checks, o.accessories, o.estimate, o.dueDate]);
    if (data(a) !== data(b)) out.push(`Editó los datos de ${n}`);
  }
  if (store === 'products') {
    if (!a) return b ? [`Agregó al inventario: ${b.name}`] : [];
    if (!b) return [`BORRÓ del inventario: ${a.name}`];
    b.entries.filter(e => !ids(a.entries).includes(e.id)).forEach(e => out.push(e.type === 'compra' ? `Entraron ${e.qty} de ${b.name} a ${usd(e.unitCostCents)}` : `Corrigió conteo de ${b.name}: ${e.qty > 0 ? '+' : ''}${e.qty} ${e.note || ''}`));
    a.entries.filter(e => !ids(b.entries).includes(e.id)).forEach(e => out.push(`BORRÓ un registro de ${b.name} (${e.qty})`));
    if (a.name !== b.name || a.priceCents !== b.priceCents || a.min !== b.min || (a.costCents !== b.costCents && a.entries.length === b.entries.length)) out.push(`Editó ${b.name}: costo ${usd(b.costCents)}, venta ${usd(b.priceCents)}`);
  }
  if (store === 'sales') {
    if (!b) return [`ANULÓ una venta de ${usd(a.totalCents)}`];
    if (!a) return [`Vendió ${b.items.map(i => `${i.qty} × ${i.name}`).join(', ')} por ${usd(b.totalCents)}`];
    b.payments.filter(p => !ids(a.payments).includes(p.id)).forEach(p => out.push(`Cobró ${usd(p.usdCents)} de una venta`));
  }
  if (store === 'movements') {
    const m = b || a;
    if (m.type !== 'compra' && (!a || !b)) out.push(`${b ? 'Anotó' : 'BORRÓ'} movimiento: ${m.concept} ${usd(m.amountCents)} (${fundName(m.fund)})`);
  }
  if (store === 'users' && b) out.push(a ? `Cambió el usuario ${b.name}` : `Creó el usuario ${b.name}`);
  return out;
}

/* Barra de reparto: el corazón de la app */
function splitBar(dist, repo, payLabel) {
  const parts = [['reposicion', repo], ['sueldo', dist.sueldo], ...distKeys(dist).map(k => [k, dist[k]])];
  const total = parts.reduce((a, [, v]) => a + Math.max(0, v), 0);
  return h`<div class="split">
    <div class="bar" aria-hidden="true">${total ? parts.map(([k, v]) => v > 0 ? h`<i class="${fundClass(k)}" style="flex:${v}"></i>` : '') : h`<i class="c-none" style="flex:1"></i>`}</div>
    <dl>${parts.map(([k, v]) => h`<div class="${fundClass(k)}"><dt>${k === 'sueldo' && payLabel ? payLabel : fundName(k)}</dt><dd>${usd(v)}</dd></div>`)}</dl></div>`;
}
