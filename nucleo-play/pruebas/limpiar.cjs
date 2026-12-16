// Borra TODOS los datos del usuario de prueba (no toca a ningún otro usuario: lo impide RLS).
const { createClient } = require('@supabase/supabase-js');
(async () => {
  const sb = createClient('https://rgwvudwyrelqrhhfxuxi.supabase.co', 'sb_publishable_8PFlzfeP-hkwdqoc-iwWeA_-mj3XADE', { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email: process.env.CORREO, password: process.env.CLAVE });
  if (error) throw error;
  const uid = data.user.id;
  if (!process.env.CORREO.endsWith('@nucleoplay.test')) throw new Error('Solo se limpia el usuario de prueba');
  const del = async (t, col = 'user_id') => { const { error: e } = await sb.from(t).delete().eq(col, uid); if (e) throw e; };
  await del('retiros'); await del('usos_capital'); await del('suscripciones'); await del('clientes'); await del('servicios'); await del('metodos_pago'); await del('ajustes');
  const { data: arch } = await sb.storage.from('imagenes').list(uid);
  if (arch?.length) await sb.storage.from('imagenes').remove(arch.map((a) => `${uid}/${a.name}`));
  console.log('limpio', uid, 'imágenes borradas:', arch?.length || 0);
})().catch((e) => { console.error(e); process.exit(1); });
