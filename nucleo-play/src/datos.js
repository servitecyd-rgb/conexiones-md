// Todo lo que lee y guarda en Supabase.
import { createClient } from '@supabase/supabase-js';
import { hoyCaracas } from './util.js';

export const SUPABASE_URL = 'https://rgwvudwyrelqrhhfxuxi.supabase.co';
// Clave pública (publishable): puede ir en la app; la seguridad la dan las reglas RLS.
export const SUPABASE_KEY = 'sb_publishable_8PFlzfeP-hkwdqoc-iwWeA_-mj3XADE';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/** Convierte errores técnicos en frases claras. */
export function mensajeError(e) {
  const m = String(e?.message || e || '');
  if (/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/Email not confirmed/i.test(m)) return 'Ese correo todavía no está confirmado en Supabase.';
  if (/Failed to fetch|NetworkError|network|Load failed|timeout/i.test(m)) return 'No hay conexión a internet. Revisa tu conexión e inténtalo de nuevo.';
  if (/No puedes retirar|No puedes usar más capital/i.test(m)) return m;
  if (/JWT|session/i.test(m)) return 'Tu sesión expiró. Vuelve a entrar.';
  if (/duplicate key/i.test(m)) return 'Ese dato ya existe.';
  return 'Ocurrió un problema: ' + m;
}

function ok({ data, error }) {
  if (error) throw error;
  return data;
}

export async function usuarioActual() {
  const { data } = await sb.auth.getSession();
  return data.session?.user || null;
}

export async function entrar(correo, clave) {
  return ok(await sb.auth.signInWithPassword({ email: correo.trim(), password: clave }));
}

export async function salir() {
  await sb.auth.signOut();
}

/** Carga todo lo que la app necesita mostrar. */
export async function cargarTodo() {
  const [servicios, metodos, clientes, actuales, historial, caja, retiros, ajustes, usosCapital] = await Promise.all([
    sb.from('servicios').select('*').order('nombre').then(ok),
    sb.from('metodos_pago').select('*').order('nombre').then(ok),
    sb.from('clientes').select('*').order('nombre').then(ok),
    sb.from('suscripciones_estado').select('*').order('fecha_vence').then(ok),
    sb.from('suscripciones').select('id,cliente_id,servicio_id,metodo_pago_id,plazo_dias,fecha_inicio,fecha_vence,precio_usdt,costo_usdt,ganancia_usdt,tasa_bs,renovada,creado_en')
      .order('fecha_inicio', { ascending: false }).then(ok),
    sb.from('caja').select('*').maybeSingle().then(ok),
    sb.from('retiros').select('*').order('creado_en', { ascending: false }).then(ok),
    sb.from('ajustes').select('*').maybeSingle().then(ok),
    sb.from('usos_capital').select('*').order('creado_en', { ascending: false }).then(ok),
  ]);

  // Fotos: el bucket es privado, así que se piden enlaces temporales.
  const rutas = clientes.map((c) => c.imagen_path).filter(Boolean);
  const fotos = {};
  if (rutas.length) {
    const { data } = await sb.storage.from('imagenes').createSignedUrls(rutas, 60 * 60 * 6);
    (data || []).forEach((f) => { if (f.signedUrl) fotos[f.path] = f.signedUrl; });
  }
  return { servicios, metodos, clientes, actuales, historial, caja, retiros, ajustes, usosCapital, fotos };
}

/** Achica la foto (máx. 320 px) para que pese poco. */
export async function achicarImagen(archivo, lado = 320) {
  const bmp = await createImageBitmap(archivo);
  const escala = Math.min(1, lado / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * escala));
  const h = Math.max(1, Math.round(bmp.height * escala));
  const lienzo = document.createElement('canvas');
  lienzo.width = w; lienzo.height = h;
  lienzo.getContext('2d').drawImage(bmp, 0, 0, w, h);
  return new Promise((res, rej) => lienzo.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo leer la imagen'))), 'image/jpeg', 0.82));
}

async function subirImagen(userId, archivo) {
  const blob = await achicarImagen(archivo);
  const ruta = `${userId}/${crypto.randomUUID()}.jpg`;
  ok(await sb.storage.from('imagenes').upload(ruta, blob, { contentType: 'image/jpeg', upsert: false }));
  return ruta;
}

async function borrarImagen(ruta) {
  if (!ruta) return;
  try { await sb.storage.from('imagenes').remove([ruta]); } catch { /* no es grave */ }
}

/**
 * Registra una venta. Si no viene clienteId, primero crea el cliente.
 */
export async function crearVenta({ userId, clienteId, nuevoCliente, venta }) {
  let idCliente = clienteId;
  let clienteCreado = null;
  let ruta = null;
  if (!idCliente) {
    if (nuevoCliente.archivo) ruta = await subirImagen(userId, nuevoCliente.archivo);
    try {
      clienteCreado = ok(await sb.from('clientes').insert({
        nombre: nuevoCliente.nombre.trim(),
        telefono: nuevoCliente.telefono?.trim() || null,
        imagen_path: ruta,
      }).select().single());
    } catch (e) { await borrarImagen(ruta); throw e; }
    idCliente = clienteCreado.id;
  }
  try {
    return ok(await sb.from('suscripciones').insert({
      cliente_id: idCliente,
      servicio_id: venta.servicio_id,
      metodo_pago_id: venta.metodo_pago_id,
      plazo_dias: venta.plazo_dias,
      precio_usdt: venta.precio_usdt,
      costo_usdt: venta.costo_usdt,
      tasa_bs: venta.tasa_bs,
      fecha_inicio: venta.fecha_inicio || hoyCaracas(),
    }).select().single());
  } catch (e) {
    if (clienteCreado) {
      await sb.from('clientes').delete().eq('id', clienteCreado.id);
      await borrarImagen(ruta);
    }
    throw e;
  }
}

export async function editarCliente({ userId, cliente, nombre, telefono, archivo, quitarFoto }) {
  let ruta = cliente.imagen_path;
  let rutaNueva = null;
  if (archivo) { rutaNueva = await subirImagen(userId, archivo); ruta = rutaNueva; } else if (quitarFoto) ruta = null;
  try {
    ok(await sb.from('clientes').update({ nombre: nombre.trim(), telefono: telefono?.trim() || null, imagen_path: ruta }).eq('id', cliente.id));
  } catch (e) { await borrarImagen(rutaNueva); throw e; }
  if (ruta !== cliente.imagen_path) await borrarImagen(cliente.imagen_path);
}

export async function editarVenta(id, cambios) {
  return ok(await sb.from('suscripciones').update(cambios).eq('id', id).select().single());
}

export async function guardarDatosAcceso(id, { correo, contrasena, perfil, pin }) {
  const limpio = (v) => (v && v.trim()) || null;
  return ok(await sb.from('suscripciones').update({
    correo: limpio(correo), contrasena: limpio(contrasena), perfil: limpio(perfil), pin: limpio(pin),
  }).eq('id', id).select().single());
}

/**
 * Renueva: crea la suscripción nueva (empieza cuando termina la anterior,
 * o hoy si ya estaba vencida) y marca la anterior como renovada.
 */
export async function renovar(anterior, tasaHoy) {
  const hoy = hoyCaracas();
  const inicio = anterior.fecha_vence >= hoy ? anterior.fecha_vence : hoy;
  const nueva = ok(await sb.from('suscripciones').insert({
    cliente_id: anterior.cliente_id,
    servicio_id: anterior.servicio_id,
    metodo_pago_id: anterior.metodo_pago_id,
    plazo_dias: anterior.plazo_dias,
    precio_usdt: anterior.precio_usdt,
    costo_usdt: anterior.costo_usdt,
    tasa_bs: tasaHoy,
    fecha_inicio: inicio,
    correo: anterior.correo, contrasena: anterior.contrasena, perfil: anterior.perfil, pin: anterior.pin,
  }).select().single());
  const { error } = await sb.from('suscripciones').update({ renovada: true }).eq('id', anterior.id);
  if (error) {
    await sb.from('suscripciones').delete().eq('id', nueva.id);
    throw error;
  }
  return nueva;
}

export async function deshacerRenovacion(nuevaId, anteriorId) {
  ok(await sb.from('suscripciones').delete().eq('id', nuevaId));
  ok(await sb.from('suscripciones').update({ renovada: false }).eq('id', anteriorId));
}

export async function retirar(monto, nota) {
  return ok(await sb.from('retiros').insert({ monto_usdt: monto, nota: nota?.trim() || null }).select().single());
}

export async function usarCapital(monto, nota) {
  return ok(await sb.from('usos_capital').insert({ monto_usdt: monto, nota: nota?.trim() || null }).select().single());
}

/**
 * La venta que esta renovó (si existe): mismo cliente y servicio, marcada como
 * renovada y que terminaba justo cuando empezó esta.
 */
export function ventaAnterior(venta, historial) {
  return historial
    .filter((h) => h.id !== venta.id && h.renovada && h.cliente_id === venta.cliente_id &&
      h.servicio_id === venta.servicio_id && h.fecha_vence <= venta.fecha_inicio)
    .sort((a, b) => b.fecha_vence.localeCompare(a.fecha_vence))[0] || null;
}

/**
 * Elimina una venta. Si era la renovación de otra, la anterior vuelve a quedar
 * pendiente (como si no se hubiera renovado). La caja se recalcula sola.
 */
export async function eliminarVenta(venta, historial) {
  const anterior = venta.renovada ? null : ventaAnterior(venta, historial);
  ok(await sb.from('suscripciones').delete().eq('id', venta.id));
  if (anterior) ok(await sb.from('suscripciones').update({ renovada: false }).eq('id', anterior.id));
  return anterior;
}

/** Elimina un cliente con todas sus ventas y su foto. */
export async function eliminarCliente(cliente) {
  ok(await sb.from('suscripciones').delete().eq('cliente_id', cliente.id));
  ok(await sb.from('clientes').delete().eq('id', cliente.id));
  await borrarImagen(cliente.imagen_path);
}

export async function guardarAjustes(userId, cambios) {
  return ok(await sb.from('ajustes').upsert({ user_id: userId, ...cambios }, { onConflict: 'user_id' }).select().single());
}

// ---- Servicios y métodos de pago ----
const COLUMNA = { servicios: 'servicio_id', metodos_pago: 'metodo_pago_id' };

export async function agregarOpcion(tabla, nombre) {
  return ok(await sb.from(tabla).insert({ nombre: nombre.trim() }).select().single());
}

export async function renombrarOpcion(tabla, id, nombre) {
  return ok(await sb.from(tabla).update({ nombre: nombre.trim() }).eq('id', id));
}

export async function activarOpcion(tabla, id, activo) {
  return ok(await sb.from(tabla).update({ activo }).eq('id', id));
}

/** Si ya tiene ventas se desactiva; si no, se borra. Devuelve 'desactivado' o 'borrado'. */
export async function quitarOpcion(tabla, id) {
  const { count, error } = await sb.from('suscripciones').select('id', { count: 'exact', head: true }).eq(COLUMNA[tabla], id);
  if (error) throw error;
  if (count > 0) {
    await activarOpcion(tabla, id, false);
    return 'desactivado';
  }
  ok(await sb.from(tabla).delete().eq('id', id));
  return 'borrado';
}
