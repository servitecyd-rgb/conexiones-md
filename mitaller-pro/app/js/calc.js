/* Cálculos de dinero. Todo se guarda en centavos de dólar (enteros). */
(function (root) {
  'use strict';
  const isFund = k => typeof k === 'string' && /^[a-z0-9_]{1,24}$/.test(k) && k !== 'abonos' && k !== 'total';
  const CLOSED = ['entregado', 'devuelto'];

  // Acepta "1.234,56", "1234.56", "12,5"
  let dec = 2; // monedas sin centavos (pesos): "80.000" son ochenta mil
  const setDec = n => { dec = n; };
  function toCents(v) {
    if (typeof v === 'number') return Math.round(v * 100);
    let s = String(v == null ? '' : v).trim().replace(/[^\d.,-]/g, '');
    if (!s) return 0;
    if (dec === 0) { const n = Number(s.replace(/[^\d]/g, '')) * 100; return s[0] === '-' ? -n : n; }
    const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
    if (c > -1 && d > -1) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (c > -1) s = s.replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }

  /* Apartados del taller: [[id, %], ...]. Lo que no es del técnico se reparte entre ellos.
     'capital' siempre existe: recibe los centavos que sobran y las pérdidas. */
  let cur = null;
  const setParts = p => { cur = p && p.length ? p.map(([k, v]) => [k, Number(v) || 0]) : null; };
  // Lo entregado guarda sus apartados; lo entregado antes de que existieran usa gastos/capital de sus pesos
  const partsOf = job => job.shares || (job.weights ? null : cur);

  // weights = [técnico, gastos, capital] (solo cuenta la parte del técnico cuando hay apartados)
  function split(profit, weights, parts) {
    const w = weights && weights.length === 3 ? weights : [1, 1, 1];
    const t = w[0] + w[1] + w[2];
    if (!parts) {
      if (profit <= 0 || t <= 0) return { sueldo: 0, gastos: 0, capital: profit };
      const sueldo = Math.floor(profit * w[0] / t);
      const gastos = Math.floor(profit * w[1] / t);
      return { sueldo, gastos, capital: profit - sueldo - gastos };
    }
    const out = { sueldo: 0 };
    for (const [k] of parts) out[k] = 0;
    out.capital = 0;
    if (profit <= 0 || t <= 0) { out.capital = profit; return out; }
    out.sueldo = Math.floor(profit * w[0] / t);
    const rest = profit - out.sueldo, pt = parts.reduce((a, [, v]) => a + v, 0);
    let left = rest;
    if (pt > 0) for (const [k, v] of parts) if (k !== 'capital') { out[k] = Math.floor(rest * v / pt); left -= out[k]; }
    out.capital = left;
    return out;
  }

  const sum = (arr, f) => (arr || []).reduce((a, x) => a + f(x), 0);
  const isSale = job => Array.isArray(job.items);
  const isClosed = job => isSale(job) || CLOSED.includes(job.status);
  const investment = job => isSale(job)
    ? sum(job.items, i => i.costCents * i.qty)
    : sum(job.parts, p => p.costCents * p.qty) + sum(job.extras, e => e.costCents);
  const price = job => (isSale(job) ? job.totalCents : job.priceCents) || 0;
  const paid = job => sum(job.payments, p => p.usdCents);

  /* El reparto se hace sobre lo COBRADO: primero se recupera la inversión
     y lo que sobra es ganancia. Mientras el equipo no se entrega, los abonos quedan retenidos. */
  function settle(job, defaultWeights) {
    const cost = investment(job), total = price(job), cobrado = paid(job);
    const weights = job.weights || defaultWeights, parts = partsOf(job);
    const out = {
      price: total, cost, paid: cobrado, profit: total - cost,
      balance: Math.max(0, total - cobrado), closed: isClosed(job),
      planned: split(total - cost, weights, parts),
      reposicion: 0, dist: { sueldo: 0, capital: 0 }, held: 0,
    };
    if (!out.closed) { out.held = cobrado; return out; }
    const c = Math.min(cobrado, total);
    if (total >= cost) {
      out.reposicion = Math.min(c, cost);
      out.dist = split(c - out.reposicion, weights, parts);
    } else if (c >= total) {
      out.reposicion = cost;
      out.dist = { sueldo: 0, capital: total - cost };
    } else out.reposicion = c;
    out.held = Math.max(0, cobrado - total);
    return out;
  }

  function funds(orders, sales, movements, weights) {
    const f = { sueldo: 0, gastos: 0, capital: 0, reposicion: 0, abonos: 0 };
    const add = (k, v) => { f[k] = (f[k] || 0) + v; };
    for (const job of [...orders, ...sales]) {
      const s = settle(job, weights);
      for (const [k, v] of Object.entries(s.dist)) add(k, v);
      add('reposicion', s.reposicion); add('abonos', s.held);
    }
    for (const m of movements) if (isFund(m.fund)) add(m.fund, m.amountCents);
    f.total = Object.values(f).reduce((a, v) => a + v, 0);
    return f;
  }

  function stockMap(products, orders, sales) {
    const m = {};
    for (const p of products) m[p.id] = sum(p.entries, e => e.qty);
    for (const o of orders) for (const x of o.parts || []) if (x.productId in m) m[x.productId] -= x.qty;
    for (const s of sales) for (const x of s.items || []) if (x.productId in m) m[x.productId] -= x.qty;
    return m;
  }

  // Costo promedio al comprar mercancía nueva
  function avgCost(stock, cost, qty, unit) {
    const prev = Math.max(0, stock);
    return prev + qty > 0 ? Math.round((prev * cost + qty * unit) / (prev + qty)) : unit;
  }

  const usdFromVes = (vesCents, rate) => (rate > 0 ? Math.round(vesCents / rate) : 0);
  const vesFromUsd = (usdCents, rate) => Math.round(usdCents * rate);

  // 0412-1234567 -> 584121234567
  let cc = '58', nlen = 10; // país del taller: prefijo y largo del número nacional
  const setCountry = (c, n) => { cc = c; nlen = n; };
  function waPhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (cc === '58') {
      if (d.startsWith('0')) d = '58' + d.slice(1);
      else if (d.length === 10 && d.startsWith('4')) d = '58' + d;
    } else if (cc && d.length === nlen) d = cc + d;
    return d;
  }

  // Comparación que no depende del orden de las claves
  const stable = v => v && typeof v === 'object'
    ? (Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}')
    : JSON.stringify(v === undefined ? null : v);
  const same = (a, b) => stable(a) === stable(b);
  const LISTS = ['payments', 'parts', 'extras', 'entries', 'photos'];
  function mergeList(base, local, remote) {
    const key = x => x && x.id ? 'id:' + x.id : stable(x);
    const was = new Set(base.map(key)), here = new Set(local.map(key)), there = new Set(remote.map(key));
    return [...remote.filter(x => !was.has(key(x)) || here.has(key(x))), ...local.filter(x => !was.has(key(x)) && !there.has(key(x)))];
  }
  /* Junta los cambios de dos teléfonos sobre el mismo registro: lo que solo cambió uno se respeta,
     y en pagos, repuestos y entradas se suman las dos partes. */
  function merge3(base, local, remote) {
    const out = {};
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const b = (base || {})[k], l = local[k], r = remote[k];
      const v = same(l, b) ? r : same(r, b) ? l : LISTS.includes(k) && Array.isArray(l) && Array.isArray(r) ? mergeList(b || [], l, r) : l;
      if (v !== undefined) out[k] = v;
    }
    return out;
  }

  /* Prueba gratis y licencia pagada. lic = { ends, paid, seen }: "ends" lo da el servidor (fin de la prueba o de lo pagado);
     "seen" es la hora más alta que ha visto el teléfono (o la del servidor), así atrasar el reloj no alarga nada. */
  const TRIAL_DAYS = 15, DAY = 864e5;
  function license(l, now) {
    if (l && l.lifetime) return { state: 'activa', days: Infinity, paid: true, lifetime: true }; // de por vida: no vence
    if (!l || !l.ends) return { state: 'prueba', days: TRIAL_DAYS, paid: false };
    const left = l.ends - Math.max(now, l.seen || 0), paid = !!l.paid;
    if (left <= 0) return { state: 'vencida', days: 0, paid };
    return { state: paid ? 'activa' : 'prueba', days: Math.ceil(left / DAY), paid };
  }
  // Plazos de códigos y regalos: 15, 30, 180 y 365 días
  const period = d => ({ 15: '15 días', 30: 'un mes', 180: '6 meses', 365: 'un año' })[d] || `${d} días`;
  // "mt-abcd 2345-wxyz" -> "ABCD2345WXYZ". Sin 0, O, 1 ni I para que no se confundan.
  function normCode(s) {
    let v = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (v.length === 14 && v.startsWith('MT')) v = v.slice(2);
    return v;
  }
  const validCode = s => /^[2-9A-HJ-NP-Z]{12}$/.test(normCode(s));

  const api = { TRIAL_DAYS, setParts, partsOf, isFund, license, period, normCode, validCode, same, merge3, setDec, setCountry, toCents, split, investment, price, paid, settle, funds, stockMap, avgCost, usdFromVes, vesFromUsd, waPhone, isClosed, CLOSED };
  root.Calc = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
