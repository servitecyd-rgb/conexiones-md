# Prueba de 15 días y códigos de activación, probados directamente contra la base local.
# Antes: ./server/local_reset.sh
import sys, time, hashlib, psycopg
sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent)); from mockapi import call, DSN
C = 'PRUEBA-1234'; h = lambda p: hashlib.sha256(('conexiones:' + p).encode()).hexdigest()
now = lambda: int(time.time() * 1000); DAY = 864e5
def sql(q, *a):
    with psycopg.connect(DSN) as db:
        cur = db.execute(q, a); return cur.fetchall() if cur.description else None
def new_code(note=''): return sql('select app.new_activation_code(%s)', note)[0][0]
def lic(shop, started=None): return call('tm_license', {'p_shop': shop, 'p_started': None if started is None else int(started)})
def age(shop, days):  # simula que el taller se creó hace N días (lo único que se puede cambiar es la base)
    sql("update app.licenses set trial_started_at = now() - make_interval(days => %s) where shop_id = %s", days, shop)

# ---- registrar y contar días con la hora del servidor
r = lic('tallerx1', now()); L = r['license']
assert r['ok'] and L['status'] == 'prueba' and not L['activated'], r
assert abs(L['ends'] - (now() + 15 * DAY)) < 60e3, L
assert lic('mal id!')['error'] == 'taller' and lic('')['error'] == 'taller'
# el teléfono no puede alargar la prueba diciendo que se creó en el futuro
assert abs(lic('tallerx2', now() + 30 * DAY)['license']['ends'] - (now() + 15 * DAY)) < 60e3
# una vez registrado, la fecha no cambia aunque el teléfono mande otra
first = lic('tallerx1')['license']['ends']; assert lic('tallerx1', now() - 1)['license']['ends'] == first
# si estuvo sin internet desde que se creó, se cuenta desde que se creó
assert lic('tallerx3', now() - 20 * DAY)['license']['status'] == 'vencida'
age('tallerx1', 14); assert lic('tallerx1')['license']['status'] == 'prueba'
age('tallerx1', 15); assert lic('tallerx1')['license']['status'] == 'vencida'
print('1 prueba de 15 días contada en el servidor')

# ---- códigos
code = new_code('Taller de Juan')
assert code.startswith('MT-') and len(code) == 17, code
assert sql('select count(*) from app.activation_codes where code_hash like %s', code) == [(0,)]   # no se guarda el código en claro
assert call('tm_activate', {'p_shop': 'tallerx1', 'p_code': 'MT-AAAA-BBBB-CCCC'})['error'] == 'codigo'
assert call('tm_activate', {'p_shop': 'noexiste9', 'p_code': code})['error'] == 'taller'
r = call('tm_activate', {'p_shop': 'tallerx1', 'p_code': code.lower().replace('-', ' ')})   # escrito en minúsculas y con espacios
assert r['ok'] and r['license']['status'] == 'activa' and r['license']['activated'], r
assert call('tm_activate', {'p_shop': 'tallerx3', 'p_code': code})['error'] == 'usado'          # un uso por taller
assert call('tm_activate', {'p_shop': 'tallerx1', 'p_code': code})['ok']                         # repetir en el mismo taller no falla
assert lic('tallerx1')['license']['status'] == 'activa'
c2 = new_code(); assert call('tm_activate', {'p_shop': 'tallerx3', 'p_code': c2[3:]})['ok']        # sin el "MT-" también sirve
assert sql('select note, used_by from app.activation_codes order by created_at') == [('Taller de Juan', 'tallerx1'), ('', 'tallerx3')]
print('2 código de activación: un solo uso, sin guardarse en claro')

# ---- el taller en la nube: al vencer, el servidor no guarda cambios pero los deja esperando
m = lambda i, n, role: {'id': i, 'name': n, 'role': role, 'weights': [1, 1, 1], 'sales': False, 'pin': h(i * 4)}
r = call('tm_setup', {'p_code': C, 'p_members': [m('a', 'Ana', 'admin'), m('b', 'Luis', 'tecnico')], 'p_shop': 'nube01', 'p_started': int(now() - 2 * DAY)})
assert r['ok'] and sql('select shop_id from app.team') == [('nube01',)]
A, B = [call('tm_login', {'p_code': C, 'p_member': i, 'p_pin': h(i * 4)})['token'] for i in 'ab']
sync = lambda t, ch=(), since=0: call('tm_sync', {'p_token': t, 'p_changes': list(ch), 'p_since': since})
ch = lambda s, i, d: {'store': s, 'id': i, 'data': d, 'base_rev': 0, 'deleted': False}
r = sync(A, [ch('orders', 'o1', {'priceCents': 100})])
assert r['applied'] and not r['held'] and r['license']['status'] == 'prueba' and r['license']['shop'] == 'nube01', r
assert 12 * DAY < r['license']['ends'] - now() < 13 * DAY + 60e3
age('nube01', 16)
r = sync(B, [ch('orders', 'o2', {'priceCents': 200}), ch('log', 'l9', {'text': 'x'})])
assert r['held'] and not r['applied'] and not r['rejected'] and r['license']['status'] == 'vencida', r
assert [x['id'] for x in r['rows']] == ['o1']                       # puede seguir viendo
assert sql("select count(*) from app.records where id in ('o2','l9')") == [(0,)]
assert not sync(A)['held']                                           # sin cambios, solo mira: no es "retenido"
r = call('tm_activate', {'p_shop': 'nube01', 'p_code': new_code('nube')}); assert r['license']['status'] == 'activa'
r = sync(B, [ch('orders', 'o2', {'priceCents': 200})]); assert r['applied'] and not r['held'], r   # lo retenido sube al activar
print('3 en la nube: vencido no guarda pero no pierde nada; al activar sube')

# ---- nadie de afuera puede leer licencias ni códigos ni crearlos
with psycopg.connect(DSN) as db:
    db.execute('set role anon')
    for q in ['select * from app.licenses', 'select * from app.activation_codes', "select app.new_activation_code('x')"]:
        try: db.execute(q); raise SystemExit('PERMITE: ' + q)
        except psycopg.errors.InsufficientPrivilege: db.rollback(); db.execute('set role anon')
print('LICENCIA OK')
