/* Sincronización entre teléfonos. La app trabaja siempre con su copia local;
   cuando hay internet sube lo pendiente y baja lo de los demás. */
'use strict';
const SYNCED = ['orders', 'products', 'sales', 'clients', 'movements', 'photos', 'log'];
const SHARED_CFG = ['name', 'address', 'phone', 'hours', 'warranty', 'rateRef', 'manual', 'template', 'money', 'color', 'logo'];
let cloud = null;                 // { id:'sync', code, cursors, creds:{ usuario:{token, pin} }, at }
let netState = 'ok', syncing = null, soon = 0;
const connected = () => !!cloud;
const saveCloud = () => DB.putRaw('kv', cloud);
const sharedCfg = c => Object.fromEntries(SHARED_CFG.map(k => [k, c[k]]));
const uiBusy = () => $('#sheet').open || !!$('#intake') || (!!document.activeElement && document.activeElement.matches('textarea, input:not([type=file])'));

async function rpc(fn, args) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
  try {
    const r = await fetch(`${CLOUD.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: CLOUD.key, 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal: stop.signal });
    if (!r.ok) throw new Error('El servidor respondió ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

/* Cada cambio local queda anotado hasta que la nube lo confirme */
async function mark(store, rid, by) {
  await DB.putRaw('outbox', { id: store + ':' + rid, store, rid, by: by || (me && me.id) || '', stamp: uid() });
}
DB.onWrite = async (store, rid, value) => {
  if (!cloud) return;
  if (store === 'kv') {
    if (rid !== 'cfg') return;
    const prev = await DB.get('synced', 'cfg:shop');
    if (prev && Calc.same(prev.data, sharedCfg(value))) return;
    await mark('cfg', 'shop');
  } else if (SYNCED.includes(store)) await mark(store, rid);
  else return;
  clearTimeout(soon); soon = setTimeout(syncNow, 1200);
};

const localData = async (store, rid) => store === 'cfg' ? sharedCfg(S.cfg) : (await DB.get(store, rid)) || null;
async function applyLocal(store, rid, data) {
  if (store === 'cfg') { if (data) { Object.assign(S.cfg, data); await DB.putRaw('kv', S.cfg); } }
  else if (data) await DB.putRaw(store, { ...data, id: rid });
  else await DB.delRaw(store, rid);
}
const setSynced = (store, rid, rev, data) => DB.putRaw('synced', { id: store + ':' + rid, rev, data: store === 'photos' ? null : data });
async function reload() {
  applyShop(); for (const s of ['orders', 'products', 'sales', 'clients', 'movements', 'users', 'log']) S[s] = await DB.all(s); }
async function setMembers(list) {
  if (Calc.same(list, S.users)) return false;
  for (const u of S.users) if (!list.some(x => x.id === u.id)) await DB.delRaw('users', u.id);
  for (const u of list) await DB.putRaw('users', u);
  S.users = list;
  if (me) me = userById(me.id) || me;
  return true;
}

function syncNow() {
  if (!cloud || !me) return Promise.resolve();
  if (syncing) return syncing;
  syncing = runSync().catch(e => { netState = 'sin'; console.warn(e); }).finally(() => { syncing = null; paintNet(); });
  return syncing;
}

async function runSync() {
  let changed = false;
  for (let round = 0; round < 60 && me; round++) {
    const box = await DB.all('outbox');
    const authorOf = e => cloud.creds[e.by] ? e.by : me.id;
    const author = box.length ? authorOf(box[0]) : me.id, cred = cloud.creds[author];
    if (!cred) { netState = 'sesion'; break; }
    const batch = [], sent = [];
    let size = 0;
    for (const e of box.filter(x => authorOf(x) === author)) {
      const data = await localData(e.store, e.rid), base = await DB.get('synced', e.id);
      const change = { store: e.store, id: e.rid, data, deleted: !data, base_rev: base ? base.rev : 0 };
      size += JSON.stringify(change).length;
      if (batch.length && (batch.length >= 25 || size > 900000)) break;
      batch.push(change); sent.push(e);
    }
    const role = (userById(author) || me).role;
    const res = await rpc('tm_sync', { p_token: cred.token, p_changes: batch, p_since: cloud.cursors[role] || 0 });
    if (!res.ok) {
      delete cloud.creds[author]; await saveCloud();
      if (author === me.id) {
        netState = 'sesion';
        const list = await rpc('tm_connect', { p_code: cloud.code }); // por si lo desactivaron o le cambiaron algo
        if (list.ok) await setMembers(list.members);
        toast('Vuelve a entrar con tu PIN'); signIn(); return;
      }
      continue;
    }
    netState = res.held ? 'vencida' : 'ok'; // vencida: el servidor no guarda, lo pendiente espera a la activación
    if (await applyLicense(res.license)) changed = true;
    const busy = uiBusy();
    const finish = async key => { const now = await DB.get('outbox', key.id); if (now && now.stamp === key.stamp) await DB.delRaw('outbox', key.id); };
    const find = x => sent.findIndex(e => e.store === x.store && e.rid === x.id);
    for (const a of res.applied) { const i = find(a); await setSynced(a.store, a.id, a.rev, batch[i].data); await finish(sent[i]); }
    for (const c of res.rejected) {
      if (busy) continue;
      await applyLocal(c.store, c.id, c.deleted ? null : c.data); await setSynced(c.store, c.id, c.rev, c.data); await finish(sent[find(c)]);
      changed = true; toast('Un cambio no estaba permitido y se deshizo');
    }
    for (const c of res.conflicts) {
      if (busy) continue;
      const key = sent[find(c)], base = await DB.get('synced', key.id), mine = await localData(c.store, c.id);
      await setSynced(c.store, c.id, c.rev, c.data);
      if (c.deleted) { await applyLocal(c.store, c.id, null); await finish(key); }
      else if (mine) { // los dos teléfonos cambiaron lo mismo: se juntan
        const merged = Calc.merge3(base && base.data, mine, c.data);
        await applyLocal(c.store, c.id, merged);
        if (Calc.same(merged, c.data)) await finish(key);
      }
      changed = true;
    }
    if (!busy) {
      for (const row of res.rows) {
        if (await DB.get('outbox', row.store + ':' + row.id)) continue;
        const before = await localData(row.store, row.id), data = row.deleted ? null : row.data;
        if (!Calc.same(before && { ...before, id: row.id }, data && { ...data, id: row.id })) { await applyLocal(row.store, row.id, data); changed = true; }
        await setSynced(row.store, row.id, row.rev, row.data);
      }
      cloud.cursors[role] = res.cursor;
      if (await setMembers(res.members)) changed = true;
    }
    cloud.at = Date.now(); await saveCloud();
    const left = await DB.all('outbox');
    if (busy || res.held || (!left.length && !res.more && author === me.id)) break;
  }
  if (changed) { await reload(); if (me && !uiBusy()) render(); }
}

/* ---- Indicador ---- */
async function paintNet() {
  const el = $('#net');
  if (!el) return;
  if (!cloud) { el.hidden = true; return; }
  const n = (await DB.all('outbox')).length;
  const ok = netState === 'ok' && !n;
  el.hidden = false; el.className = ok ? 'ok' : 'wait';
  el.textContent = ok ? 'Al día' : netState === 'vencida' ? `Sin activar, ${n} por subir` : netState === 'ok' ? 'Subiendo' : n ? `Sin conexión, ${n} por subir` : 'Sin conexión';
}

/* ---- Conectar este teléfono ---- */
async function loginMember(code, id, pinHash) {
  const r = await rpc('tm_login', { p_code: code, p_member: id, p_pin: pinHash });
  if (r.ok) { cloud.creds[id] = { token: r.token, pin: pinHash }; await saveCloud(); }
  return r;
}
async function uploadShop(code) {
  const locals = [...S.users];
  const r = await rpc('tm_setup', { p_code: code, p_shop: lic && lic.shop, p_started: lic && trialStart(), p_members: locals.map(u => ({ id: u.id, name: u.name, role: u.role, weights: u.weights, sales: u.sales, active: u.active, pin: u.pin })) });
  if (!r.ok) throw new Error('No se pudo crear el taller en la nube (' + r.error + ')');
  cloud = { id: 'sync', code, cursors: {}, creds: {}, at: 0 };
  await saveCloud();
  for (const u of locals) await loginMember(code, u.id, u.pin);
  await setMembers(r.members);
  for (const store of SYNCED) for (const x of await DB.all(store)) await mark(store, x.id, store === 'log' ? x.userId : me.id);
  await mark('cfg', 'shop', me.id);
}
async function joinShop(code, members) {
  cloud = { id: 'sync', code, cursors: {}, creds: {}, at: 0 };
  await DB.replaceAll({ kv: [S.cfg, cloud, ...(lic ? [lic] : [])], users: members }); // la licencia la corrige el servidor al sincronizar
  await reload();
}
function cloudSheet() {
  sheet('Conectar con el taller', h`<p>Escribe el código del taller. Es el mismo en los tres teléfonos.</p>
    ${field('Código', 'code', '', 'autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX-XXXX"')}<p class="hint">Necesitas internet.</p>`,
    async (d, f) => {
      const code = d.code.trim().toUpperCase();
      let r;
      try { r = await rpc('tm_connect', { p_code: code }); } catch (e) { return fail(f, 'No hay conexión con la nube. Revisa el internet.'); }
      if (!r.ok) return fail(f, 'Ese código no es correcto.');
      if (!r.members.length) {
        if (!isAdmin()) return fail(f, S.users.length ? 'La nube está vacía. Entra como administrador en el teléfono que tiene los datos y conéctalo desde Ajustes.' : 'Primero crea los usuarios en este teléfono y conéctalo desde Ajustes.');
        await uploadShop(code); toast('Taller conectado'); setTimeout(syncNow, 50); setTimeout(render, 80);
        return;
      }
      const join = async () => { await joinShop(code, r.members); signIn(); toast('Conectado. Entra con tu nombre y PIN'); };
      const mine = S.orders.length + S.products.length + S.sales.length;
      if (!mine) return join();
      setTimeout(() => confirmSheet('Este teléfono ya tiene datos', `Se reemplazan por los del taller: aquí hay ${S.orders.length} órdenes y ${S.products.length} artículos que no se van a subir. Si los necesitas, guarda un respaldo antes.`, 'Reemplazar', join), 0);
    }, 'Conectar');
}
