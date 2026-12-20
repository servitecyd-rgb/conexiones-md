const test = require('node:test'), assert = require('node:assert');
const C = require('../app/js/calc.js');
const order = (o) => Object.assign({ status: 'entregado', parts: [{ costCents: 1500, qty: 1 }], extras: [], priceCents: 4500, payments: [{ usdCents: 4500 }] }, o);

test('montos con coma o punto', () => {
  assert.equal(C.toCents('1.234,56'), 123456);
  assert.equal(C.toCents('1,234.56'), 123456);
  assert.equal(C.toCents('12,5'), 1250);
  assert.equal(C.toCents('939.3233'), 93932);
});
test('45 cobrado, 15 invertido: 10 para cada parte y 15 se repone', () => {
  const s = C.settle(order(), [1, 1, 1]);
  assert.deepEqual(s.dist, { sueldo: 1000, gastos: 1000, capital: 1000 });
  assert.equal(s.reposicion, 1500);
});
test('los centavos sobrantes no se pierden', () => {
  for (let p = 0; p < 500; p++) { const d = C.split(p, [1, 1, 1]); assert.equal(d.sueldo + d.gastos + d.capital, p); }
});
test('abono antes de entregar queda retenido', () => {
  const s = C.settle(order({ status: 'reparando', payments: [{ usdCents: 2000 }] }));
  assert.equal(s.held, 2000); assert.equal(s.reposicion, 0); assert.equal(s.dist.sueldo, 0);
});
test('entregado con deuda: primero se recupera la inversión', () => {
  const s = C.settle(order({ payments: [{ usdCents: 2100 }] }));
  assert.equal(s.reposicion, 1500); assert.equal(s.balance, 2400);
  assert.deepEqual(s.dist, { sueldo: 200, gastos: 200, capital: 200 });
});
test('garantía sin cobro: la pérdida sale de capital', () => {
  const s = C.settle(order({ priceCents: 0, payments: [] }));
  assert.equal(s.dist.capital, -1500); assert.equal(s.reposicion, 1500);
});
test('el total de fondos es el dinero cobrado menos lo gastado', () => {
  const f = C.funds([order(), order({ status: 'recibido', payments: [{ usdCents: 500 }] })], [], [{ fund: 'gastos', amountCents: -300 }], [1, 1, 1]);
  assert.equal(f.total, 4500 + 500 - 300);
});
test('inventario y costo promedio', () => {
  const m = C.stockMap([{ id: 'a', entries: [{ qty: 5 }] }], [{ parts: [{ productId: 'a', qty: 2 }] }], [{ items: [{ productId: 'a', qty: 1 }] }]);
  assert.equal(m.a, 2); assert.equal(C.avgCost(2, 1000, 2, 2000), 1500);
});
test('bolívares y teléfono', () => {
  assert.equal(C.usdFromVes(C.vesFromUsd(1000, 939.3233), 939.3233), 1000);
  assert.equal(C.waPhone('0412-0565259'), '584120565259');
});
test('dos teléfonos sobre la misma orden: se suman pagos y repuestos', () => {
  const base = { status: 'recibido', priceCents: 0, payments: [], parts: [{ id: 'p1' }] };
  const a = { status: 'recibido', priceCents: 2000, payments: [{ id: 'x' }], parts: [{ id: 'p1' }] };
  const b = { status: 'listo', priceCents: 0, payments: [{ id: 'y' }], parts: [] };
  const m = C.merge3(base, a, b);
  assert.equal(m.priceCents, 2000); assert.equal(m.status, 'listo');
  assert.deepEqual(m.payments.map(p => p.id).sort(), ['x', 'y']); assert.deepEqual(m.parts, []);
  assert.ok(C.same({ a: 1, b: [2] }, { b: [2], a: 1 }));
});
test('pesos sin centavos y WhatsApp por país', () => {
  C.setDec(0); assert.equal(C.toCents('80.000'), 8000000); assert.equal(C.toCents('1.250.000'), 125000000); assert.equal(C.toCents('45000'), 4500000);
  C.setDec(2); assert.equal(C.toCents('35,50'), 3550);
  C.setCountry('57', 10); assert.equal(C.waPhone('300 123 4567'), '573001234567'); assert.equal(C.waPhone('+57 300 123 4567'), '573001234567');
  C.setCountry('51', 9); assert.equal(C.waPhone('987654321'), '51987654321');
  C.setCountry('58', 10); assert.equal(C.waPhone('0412-0565259'), '584120565259');
});

test('prueba de 15 días: cuenta días y vence', () => {
  const D = 864e5, t0 = Date.UTC(2026, 0, 1), lic = { ends: t0 + 15 * D, paid: false, seen: t0 };
  assert.deepEqual(C.license(lic, t0), { state: 'prueba', days: 15, paid: false });
  assert.deepEqual(C.license(lic, t0 + 14 * D + 1), { state: 'prueba', days: 1, paid: false });
  assert.deepEqual(C.license(lic, t0 + 15 * D), { state: 'vencida', days: 0, paid: false });
  assert.equal(C.license(null, t0).state, 'prueba');
});
test('licencia pagada: activa con días y también vence', () => {
  const D = 864e5, t0 = Date.UTC(2026, 0, 1), lic = { ends: t0 + 30 * D, paid: true, seen: t0 };
  assert.deepEqual(C.license(lic, t0 + D), { state: 'activa', days: 29, paid: true });
  assert.deepEqual(C.license(lic, t0 + 31 * D), { state: 'vencida', days: 0, paid: true });
});
test('atrasar el reloj no alarga la prueba', () => {
  const D = 864e5, t0 = Date.UTC(2026, 0, 1), lic = { ends: t0 + 15 * D, paid: false, seen: t0 + 16 * D };
  assert.equal(C.license(lic, t0 + 2 * D).state, 'vencida');
  assert.equal(C.license({ ...lic, seen: t0 + 10 * D }, t0).days, 5);
});
test('de por vida: nunca vence, aunque el reloj avance años', () => {
  const D = 864e5, t0 = Date.UTC(2026, 0, 1), lic = { ends: 253402300799000, paid: true, lifetime: true, seen: t0 };
  assert.deepEqual(C.license(lic, t0 + 4000 * D), { state: 'activa', days: Infinity, paid: true, lifetime: true });
  // al quitárselo, el servidor manda la fecha anterior y vuelve a contar
  assert.equal(C.license({ ends: t0 + 10 * D, paid: true, lifetime: false, seen: t0 }, t0 + 11 * D).state, 'vencida');
});
test('plazos de códigos y regalos', () => {
  assert.deepEqual([15, 30, 180, 365].map(C.period), ['15 días', 'un mes', '6 meses', 'un año']);
});
test('código de activación: se acepta con o sin guiones y MT', () => {
  assert.equal(C.normCode('mt-abcd 2345-wxyz'), 'ABCD2345WXYZ');
  assert.equal(C.normCode('ABCD2345WXYZ'), 'ABCD2345WXYZ');
  assert.ok(C.validCode('MT-ABCD-2345-WXYZ') && C.validCode('abcd2345wxyz'));
  assert.ok(!C.validCode('MT-ABCD-2345-WXY') && !C.validCode('MT-ABC0-2345-WXYZ') && !C.validCode(''));
});

test('apartados: 50% al trabajador y el otro 50% en tres partes', () => {
  C.setParts([['capital', 50], ['local', 30], ['socio', 20]]);
  const s = C.settle(order(), [50, 25, 25]); // ganancia 3000
  assert.deepEqual(s.dist, { sueldo: 1500, capital: 750, local: 450, socio: 300 });
  assert.equal(s.reposicion, 1500);
  const f = C.funds([order()], [], [{ fund: 'local', amountCents: -200 }, { fund: '<x>', amountCents: 999 }], [50, 25, 25]);
  assert.equal(f.local, 250); assert.equal(f['<x>'], undefined); assert.equal(f.total, 4300);
  C.setParts(null);
});
test('apartados: todo el resto a la tienda; los centavos y pérdidas van a capital', () => {
  C.setParts([['capital', 100], ['gastos', 0]]);
  assert.deepEqual(C.split(1001, [50, 25, 25], [['capital', 100], ['gastos', 0]]), { sueldo: 500, capital: 501, gastos: 0 });
  for (let p = 0; p < 300; p++) { const d = C.split(p, [33.3, 1, 1], [['a', 1], ['capital', 1], ['b', 1]]); assert.equal(d.sueldo + d.a + d.b + d.capital, p); }
  const loss = C.settle(order({ priceCents: 1000, payments: [{ usdCents: 1000 }] }), [50, 25, 25]);
  assert.equal(loss.dist.capital, -500);
  C.setParts(null);
});
test('lo entregado antes no cambia cuando se cambian los apartados', () => {
  C.setParts([['capital', 100]]);
  const viejo = order({ weights: [1, 1, 1] }); // entregado sin apartados guardados: gastos/capital como antes
  assert.deepEqual(C.settle(viejo, [1, 1, 1]).dist, { sueldo: 1000, gastos: 1000, capital: 1000 });
  const congelado = order({ weights: [50, 25, 25], shares: [['gastos', 50], ['capital', 50]] });
  assert.deepEqual(C.settle(congelado, [1, 1, 1]).dist, { sueldo: 1500, gastos: 750, capital: 750 });
  const abierto = order({ status: 'listo' }); // sin entregar: usa los apartados de hoy
  assert.deepEqual(C.settle(abierto, [50, 25, 25]).planned, { sueldo: 1500, capital: 1500 });
  C.setParts(null);
});
