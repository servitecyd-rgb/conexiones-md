/* Tipos de taller y monedas: lo que cambia según el negocio de cada quien. */
'use strict';

/* ---- Moneda ---- */
const MONEY = {
  usd_bs: { cc: '58', nlen: 10, phone: '0412-0000000', id: 'Cédula', label: 'Dólares y bolívares (Venezuela, tasa BCV)', sym: '$', dec: 2, locale: 'es-VE', bs: true, methods: ['Efectivo $', 'Efectivo Bs', 'Pago móvil', 'Punto de venta', 'Transferencia Bs', 'Binance'], ves: ['Efectivo Bs', 'Pago móvil', 'Punto de venta', 'Transferencia Bs'] },
  usd: { cc: '', nlen: 0, phone: '', id: 'Documento', label: 'Solo dólares', sym: '$', dec: 2, locale: 'es-VE', methods: ['Efectivo', 'Transferencia', 'Zelle', 'Binance', 'Tarjeta'], ves: [] },
  cop: { cc: '57', nlen: 10, phone: '300 123 4567', id: 'Cédula', label: 'Pesos colombianos', sym: '$', dec: 0, locale: 'es-CO', methods: ['Efectivo', 'Nequi', 'Daviplata', 'Transferencia', 'Datáfono'], ves: [] },
  mxn: { cc: '52', nlen: 10, phone: '55 1234 5678', id: 'Documento', label: 'Pesos mexicanos', sym: '$', dec: 2, locale: 'es-MX', methods: ['Efectivo', 'Transferencia', 'Tarjeta'], ves: [] },
  pen: { cc: '51', nlen: 9, phone: '987 654 321', id: 'DNI', label: 'Soles peruanos', sym: 'S/', dec: 2, locale: 'es-PE', methods: ['Efectivo', 'Yape', 'Plin', 'Transferencia', 'Tarjeta'], ves: [] },
};
const money_ = () => MONEY[S.cfg && MONEY[S.cfg.money] ? S.cfg.money : 'usd_bs'];

/* ---- Tipos de taller ----
   fields: lo que se anota del equipo al recibirlo. title: qué campos forman el nombre en las listas.
   secret: no se imprime en el recibo. half: ocupa media fila. */
const f_ = (k, label, ph = '', o = {}) => ({ k, label, ph, ...o });
const TALLERES = {
  celulares: {
    label: 'Celulares y tecnología', hint: 'Celulares, tablets, microsoldadura', icon: 'phone', noun: 'equipo', nouns: 'Equipos', f: false, warranty: 1,
    fields: [f_('type', 'Tipo', '', { options: ['Celular Android', 'iPhone', 'Tablet', 'Otro'] }), f_('brand', 'Marca', 'Samsung', { half: true }), f_('model', 'Modelo', 'A14', { half: true }), f_('imei', 'IMEI o serial', '', { half: true }), f_('color', 'Color', '', { half: true }), f_('unlock', 'Clave o patrón de desbloqueo', '', { secret: true })],
    title: ['brand', 'model'], titleFallback: 'type',
    faults: ['No enciende', 'Pantalla rota', 'Táctil falla', 'No carga', 'Batería', 'Cámara', 'Sonido o micrófono', 'Botones', 'Sin señal o wifi', 'Mojado', 'Golpes o rayones', 'Tapa trasera rota', 'Software o cuenta'],
    access: ['Chip SIM', 'Memoria SD', 'Forro', 'Cargador', 'Cable', 'Bolso'],
    services: ['Cambio de pantalla', 'Cambio de batería', 'Centro de carga', 'Software', 'Microsoldadura', 'Desbloqueo', 'Mantenimiento', 'Cámara'],
    cats: ['Pantalla', 'Batería', 'Centro de carga', 'Flex', 'Cámara', 'Chip o placa', 'Accesorio', 'Insumo', 'Otro'],
    terms: 'No cubre golpes ni humedad.', placeholder: 'Ej: se cayó y no da imagen',
  },
  computadores: {
    label: 'Computadores y laptops', hint: 'Mantenimiento, formateo, repuestos', icon: 'laptop', noun: 'equipo', nouns: 'Equipos', f: false, warranty: 1,
    fields: [f_('type', 'Tipo', '', { options: ['Laptop', 'Computador de escritorio', 'Todo en uno', 'Impresora', 'Otro'] }), f_('brand', 'Marca', 'HP', { half: true }), f_('model', 'Modelo', 'Pavilion 15', { half: true }), f_('imei', 'Serial', '', { half: true }), f_('specs', 'Disco y memoria', '512 GB, 8 GB RAM', { half: true }), f_('unlock', 'Clave de ingreso', '', { secret: true })],
    title: ['brand', 'model'], titleFallback: 'type',
    faults: ['No enciende', 'Pantalla dañada', 'Muy lento', 'Virus', 'No carga', 'Sobrecalienta', 'Teclado o touchpad', 'Disco dañado', 'Sin wifi', 'Se reinicia', 'Pantalla azul', 'Mojado'],
    access: ['Cargador', 'Mouse', 'Maleta', 'Cable de poder', 'Batería'],
    services: ['Formateo e instalación', 'Mantenimiento y limpieza', 'Cambio de disco', 'Más memoria RAM', 'Cambio de pantalla', 'Cambio de teclado', 'Eliminar virus', 'Recuperar información'],
    cats: ['Disco', 'Memoria RAM', 'Pantalla', 'Teclado', 'Cargador', 'Batería', 'Cable o conector', 'Pasta térmica e insumos', 'Otro'],
    terms: 'No cubre daños por humedad, golpes ni software instalado después.', placeholder: 'Ej: muy lento y se apaga solo',
  },
  motos: {
    label: 'Motos', hint: 'Mecánica, aceite, frenos, mantenimiento', icon: 'moto', noun: 'moto', nouns: 'Motos', f: true, warranty: 1, km: true,
    fields: [f_('plate', 'Placa', 'ABC12D', { half: true, upper: true }), f_('brand', 'Marca', 'Honda', { half: true }), f_('model', 'Modelo', 'CB 190', { half: true }), f_('year', 'Año', '2021', { half: true, num: true }), f_('km', 'Kilometraje', '25000', { half: true, num: true }), f_('color', 'Color', '', { half: true })],
    title: ['brand', 'model', 'plate'],
    faults: ['No prende', 'Cambio de aceite', 'Frenos', 'Cadena y piñones', 'Llantas', 'Batería', 'Luces', 'Embrague', 'Se apaga', 'Carburador o inyección', 'Suspensión', 'Ruido en el motor'],
    access: ['Casco', 'Llaves', 'Documentos', 'Maletero', 'Herramienta'],
    services: ['Cambio de aceite', 'Kit de arrastre', 'Pastillas de freno', 'Sincronización', 'Cambio de llanta', 'Cambio de batería', 'Ajuste de embrague', 'Revisión general'],
    cats: ['Aceite y lubricantes', 'Frenos', 'Kit de arrastre', 'Llantas', 'Filtros', 'Bujías y eléctrico', 'Baterías', 'Insumo', 'Otro'],
    terms: 'El taller no responde por objetos dejados en la moto. No cubre mal uso.', placeholder: 'Ej: no prende en frío y se apaga',
  },
  carros: {
    label: 'Carros (mecánica)', hint: 'Revisión, cotización y reparación', icon: 'car', noun: 'vehículo', nouns: 'Vehículos', f: false, warranty: 1, km: true, approval: true,
    fields: [f_('plate', 'Placa', 'ABC123', { half: true, upper: true }), f_('type', 'Tipo', '', { half: true, options: ['Automóvil', 'Camioneta', 'Campero', 'Camión', 'Otro'] }), f_('brand', 'Marca', 'Chevrolet', { half: true }), f_('model', 'Línea', 'Spark GT', { half: true }), f_('year', 'Año', '2018', { half: true, num: true }), f_('km', 'Kilometraje', '60000', { half: true, num: true }), f_('color', 'Color', '', { half: true })],
    title: ['brand', 'model', 'plate'],
    faults: ['No arranca', 'Cambio de aceite', 'Frenos', 'Suspensión', 'Alineación y balanceo', 'Motor pierde fuerza', 'Aire acondicionado', 'Batería', 'Luz del tablero', 'Ruido', 'Recalienta', 'Revisión general'],
    access: ['Llaves', 'Documentos', 'Llanta de repuesto', 'Herramienta', 'Gato'],
    services: ['Cambio de aceite y filtro', 'Pastillas y discos', 'Alineación y balanceo', 'Revisión de suspensión', 'Cambio de batería', 'Diagnóstico con escáner', 'Cambio de correa', 'Aire acondicionado'],
    cats: ['Aceite y lubricantes', 'Filtros', 'Frenos', 'Suspensión', 'Baterías', 'Correas y mangueras', 'Eléctrico', 'Insumo', 'Otro'],
    terms: 'El taller no responde por objetos de valor dejados en el vehículo. La garantía cubre solo el trabajo realizado.', placeholder: 'Ej: ruido al frenar y vibra el timón',
  },
  electro: {
    label: 'Electrodomésticos y aires', hint: 'Neveras, lavadoras, aires, televisores', icon: 'fridge', noun: 'equipo', nouns: 'Equipos', f: false, warranty: 3,
    fields: [f_('type', 'Qué es', '', { options: ['Nevera', 'Lavadora', 'Aire acondicionado', 'Televisor', 'Cocina o estufa', 'Microondas', 'Otro'] }), f_('brand', 'Marca', 'LG', { half: true }), f_('model', 'Modelo', '', { half: true }), f_('imei', 'Serial', '', { half: true }), f_('place', 'Dónde se atiende', '', { half: true, options: ['En el taller', 'En casa del cliente'] }), f_('address', 'Dirección de la visita', 'Solo si va a su casa')],
    title: ['type', 'brand', 'model'],
    faults: ['No enciende', 'No enfría', 'Hace ruido', 'Gotea o bota agua', 'No calienta', 'No centrifuga', 'Falla la tarjeta', 'Fuga de gas', 'Se apaga solo', 'Mantenimiento'],
    access: ['Control remoto', 'Cable de poder', 'Manguera', 'Base o soporte'],
    services: ['Carga de gas', 'Cambio de compresor', 'Cambio de tarjeta', 'Limpieza y mantenimiento', 'Cambio de motor', 'Cambio de resistencia', 'Instalación', 'Visita de diagnóstico'],
    cats: ['Compresor', 'Tarjeta electrónica', 'Motor', 'Gas refrigerante', 'Sensor o termostato', 'Resistencia', 'Cable y conectores', 'Insumo', 'Otro'],
    terms: 'La garantía cubre el repuesto y el trabajo realizado. No cubre variaciones de voltaje ni mal uso.', placeholder: 'Ej: la nevera no enfría y hace ruido',
  },
  bicicletas: {
    label: 'Bicicletas', hint: 'Mecánica de bicis y patinetas eléctricas', icon: 'bike', noun: 'bicicleta', nouns: 'Bicicletas', f: true, warranty: 1,
    fields: [f_('type', 'Tipo', '', { options: ['Montaña', 'Ruta', 'Urbana', 'Eléctrica', 'Patineta eléctrica', 'Otro'] }), f_('brand', 'Marca', 'GW', { half: true }), f_('model', 'Modelo', '', { half: true }), f_('size', 'Talla o rin', 'Rin 29', { half: true }), f_('color', 'Color', '', { half: true }), f_('imei', 'Serial del cuadro', '')],
    title: ['type', 'brand', 'model'],
    faults: ['Frenos', 'Cambios desajustados', 'Llanta pinchada', 'Cadena', 'Rueda chueca', 'Suspensión', 'Batería', 'Motor eléctrico', 'Ruido', 'Mantenimiento general'],
    access: ['Casco', 'Luces', 'Candado', 'Cargador', 'Pinchazos'],
    services: ['Ajuste de frenos', 'Ajuste de cambios', 'Cambio de llanta', 'Cambio de cadena', 'Centrado de rueda', 'Mantenimiento completo', 'Cambio de cables', 'Revisión de batería'],
    cats: ['Llantas y neumáticos', 'Frenos', 'Cadenas y piñones', 'Cables y guayas', 'Cambios', 'Baterías', 'Accesorio', 'Insumo', 'Otro'],
    terms: 'La garantía cubre solo el trabajo realizado, no el desgaste normal.', placeholder: 'Ej: los frenos no agarran y la cadena salta',
  },
  otro: {
    label: 'Otro tipo de taller', hint: 'Una plantilla sencilla para cualquier oficio', icon: 'wrench', noun: 'equipo', nouns: 'Equipos', f: false, warranty: 1,
    fields: [f_('type', 'Qué es', 'Describe el equipo'), f_('brand', 'Marca', '', { half: true }), f_('model', 'Modelo', '', { half: true }), f_('imei', 'Serial o placa', '', { half: true }), f_('color', 'Color', '', { half: true })],
    title: ['type', 'brand', 'model'],
    faults: ['No funciona', 'Hace ruido', 'Se daña a ratos', 'Mantenimiento', 'Revisión', 'Piezas rotas'],
    access: ['Cargador o cable', 'Accesorios', 'Caja'],
    services: ['Revisión', 'Mantenimiento', 'Reparación', 'Cambio de repuesto', 'Limpieza', 'Ajuste'],
    cats: ['Repuesto', 'Accesorio', 'Insumo', 'Herramienta', 'Otro'],
    terms: 'La garantía cubre solo el trabajo realizado.', placeholder: 'Cuenta qué le pasa',
  },
};
const T = () => TALLERES[S.cfg && TALLERES[S.cfg.template] ? S.cfg.template : 'celulares'];

/* Estados de la orden. Las claves no cambian; solo el nombre. */
const STATUS_BASE = {
  recibido: 'Recibido', diagnostico: 'En diagnóstico', aprobacion: 'Esperando aprobación', repuesto: 'Esperando repuesto', reparando: 'En reparación',
  listo: 'Listo para entregar', entregado: 'Entregado', devuelto: 'Devuelto sin reparar',
};
const STATUS = { ...STATUS_BASE };
let METHODS = MONEY.usd_bs.methods;
const isVes = m => money_().ves.includes(m);
const cs = () => money_().sym;
const uses = k => !!money_()[k];

let mf = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/* Se llama al arrancar y cada vez que cambia el tipo de taller o la moneda */
function applyShop() {
  const m = money_(), t = T();
  mf = new Intl.NumberFormat(m.locale, { minimumFractionDigits: m.dec, maximumFractionDigits: m.dec });
  Calc.setDec(m.dec); Calc.setCountry(m.cc, m.nlen);
  METHODS = m.methods;
  Object.assign(STATUS, STATUS_BASE, { listo: t.f ? 'Lista para entregar' : 'Listo para entregar', devuelto: t.f ? 'Devuelta sin reparar' : 'Devuelto sin reparar', entregado: t.f ? 'Entregada' : 'Entregado' });
  if (typeof document !== 'undefined') applyBrand();
}
/* Orden de los estados en la lista: el de aprobación solo existe en los talleres que cotizan */
const statusKeys = () => Object.keys(STATUS).filter(k => k !== 'aprobacion' || T().approval);

const BRAND_COLORS = {
  naranja: ['#ff7a1a', '#d85a00'], azul: ['#4d8dff', '#1f5fd6'], verde: ['#2fd07f', '#0f8a4b'], morado: ['#a77bff', '#6d3fd6'], rojo: ['#ff5d5d', '#c62828'], turquesa: ['#20d3c2', '#0a8f84'],
};
function applyBrand() {
  const [dark, light] = BRAND_COLORS[S.cfg.color] || BRAND_COLORS.naranja, c = S.cfg.theme === 'claro' ? light : dark, r = document.documentElement.style;
  r.setProperty('--orange', c); r.setProperty('--sueldo', c);
}

/* Palabras del tipo de taller, con su género */
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const W = {
  noun: () => T().noun, nouns: () => T().nouns.toLowerCase(), Nouns: () => T().nouns,
  el: () => (T().f ? 'la ' : 'el ') + T().noun, del: () => (T().f ? 'de la ' : 'del ') + T().noun,
  un: () => (T().f ? 'una ' : 'un ') + T().noun, este: () => (T().f ? 'esta ' : 'este ') + T().noun,
  a: () => (T().f ? 'a' : 'o'), // listo, entregado, recibido
};
const fieldOf = k => T().fields.find(f => f.k === k);
const ALL_LABELS = Object.assign({}, ...Object.values(TALLERES).flatMap(t => t.fields.map(f => ({ [f.k]: f.label }))));
/* Nombre corto del equipo para las listas */
const deviceName = (d, t = T()) => t.title.map(k => d[k]).filter(Boolean).join(' ') || (t.titleFallback && d[t.titleFallback]) || Object.values(d).find(v => v && typeof v === 'string') || 'Sin nombre';
/* Datos del equipo como [etiqueta, valor], con los campos del taller primero */
function deviceInfo(d, withSecret, skipTitle) {
  const own = T().fields.map(f => f.k), keys = [...own, ...Object.keys(d).filter(k => !own.includes(k))];
  return keys.filter(k => d[k] && (withSecret || !(fieldOf(k) || {}).secret) && !(skipTitle && T().title.includes(k))).map(k => [(fieldOf(k) || {}).label || ALL_LABELS[k] || k, d[k]]);
}
function deviceFields(d) {
  const out = [];
  let pair = [];
  const flush = () => { if (pair.length) out.push(h`<div class="two">${pair}</div>`); pair = []; };
  for (const f of T().fields) {
    const attrs = [f.ph && !f.options ? `placeholder="${f.ph.replace(/"/g, '')}"` : '', f.num ? 'inputmode="numeric"' : '', f.upper ? 'autocapitalize="characters"' : '', 'autocomplete="off"'].join(' ');
    const input = f.options ? select(f.label, f.k, f.options.map(x => [x, x]), d[f.k] || f.options[0]) : field(f.label, f.k, d[f.k] || '', attrs);
    if (f.half) { pair.push(input); if (pair.length === 2) flush(); } else { flush(); out.push(input); }
  }
  flush();
  return out;
}
