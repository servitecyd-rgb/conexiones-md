# Prueba gratis, registro por WhatsApp y códigos de activación, probados directamente contra la base local.
# Antes: ./server/local_reset.sh
import sys, time, hashlib, psycopg
sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent)); from mockapi import call, DSN
h = lambda p: hashlib.sha256(('conexiones:' + p).encode()).hexdigest()
now = lambda: int(time.time() * 1000); DAY = 864e5; MIN = 60e3
def sql(q, *a):
    with psycopg.connect(DSN) as db:
        cur = db.execute(q, a); return cur.fetchall() if cur.description else None
def new_code(days=30, note=''): return sql('select app.new_activation_code(%s, %s)', days, note)[0][0]
def reg(shop, phone='573001234567', name='Taller'): return call('tm_register', {'p_shop': shop, 'p_phone': phone, 'p_name': name})
def lic(shop): return call('tm_license', {'p_shop': shop})['license']
def act(shop, code): return call('tm_activate', {'p_shop': shop, 'p_code': code})
def shift(shop, days):  # pasa el tiempo N días para ese taller (lo único que manda es la hora del servidor)
    sql("update app.licenses set trial_started_at = trial_started_at - make_interval(days => %s), paid_until = paid_until - make_interval(days => %s) where shop_id = %s", days, days, shop)
near = lambda a, b: abs(a - b) < MIN

# ---- (a) registro al crear el taller, con su WhatsApp
r = reg('tallera1', '+57 300 123 4567', 'Taller El Rápido'); L = r['license']
assert r['ok'] and L['status'] == 'prueba' and L['trial'] and not L['paid'] and near(L['ends'], now() + 15 * DAY), r
assert sql("select phone, name from app.licenses where shop_id='tallera1'") == [('573001234567', 'Taller El Rápido')]
assert reg('mal id!')['error'] == 'taller' and reg('tallerb1', '123')['error'] == 'telefono'
assert reg('tallera1')['license']['ends'] == L['ends']                 # reintentar (se cortó el internet) no cambia nada
r = reg('tallerz9', '57 300-123-4567')                                 # mismo número escrito distinto: no hay otra prueba
assert r['ok'] and r['license']['status'] == 'vencida' and not r['license']['trial'], r
assert reg('tallerc1', '573009999999')['license']['status'] == 'prueba'  # otro número sí tiene su prueba
print('a registro con WhatsApp; un mismo número no abre otra prueba')

# ---- reloj manipulado: el servidor solo usa su propia hora
for fn, args in [('tm_register', 'text, text, text, text, text'), ('tm_sign_in', 'text, text'), ('tm_license', 'text'), ('tm_activate', 'text, text')]:
    got = sql("select pg_get_function_identity_arguments(%s::regprocedure)", f'public.{fn}({args})')[0][0]
    assert 'bigint' not in got and 'timestamp' not in got, (fn, got)    # el teléfono no tiene cómo mandar su hora
shift('tallera1', 14); assert lic('tallera1')['status'] == 'prueba' and near(lic('tallera1')['ends'], now() + DAY)
shift('tallera1', 1); assert lic('tallera1')['status'] == 'vencida'
assert near(lic('tallera1')['now'], now())                               # el teléfono recibe la hora real para corregir la suya
print('reloj: el vencimiento solo depende de la hora del servidor')

# ---- (d) códigos mensuales y anuales; renovar suma
m1, y1 = new_code(30, 'Juan mes 1'), new_code(365, 'Juan año')
assert m1.startswith('MT-') and len(m1) == 17
assert sql('select count(*) from app.activation_codes where code_hash like %s', m1) == [(0,)]   # no se guarda en claro
try: new_code(7); raise SystemExit('aceptó un código de 7 días')
except psycopg.errors.RaiseException: pass
r = act('tallera1', m1.lower().replace('-', ' '))                        # vencido, escrito en minúsculas y con espacios
assert r['ok'] and r['days'] == 30 and r['license']['status'] == 'activa' and near(r['license']['ends'], now() + 30 * DAY), r
r = act('tallera1', y1[3:])                                              # renovar antes de vencer: se suma al final
assert r['ok'] and near(r['license']['ends'], now() + 395 * DAY), r
r = act('tallerc1', new_code(30))                                        # en prueba (15 días): no pierde los que le quedan
assert near(r['license']['ends'], now() + 45 * DAY), r
shift('tallerc1', 46); assert lic('tallerc1')['status'] == 'vencida'      # el mes pagado también vence
assert act('tallerc1', new_code(30))['license']['status'] == 'activa'     # y se renueva desde hoy
assert near(lic('tallerc1')['ends'], now() + 30 * DAY)
print('d códigos de 30 o 365 días; renovar suma sin perder días')

# ---- (e) código repetido y código ajeno
r = act('tallera1', m1); assert r['error'] == 'repetido' and near(r['license']['ends'], now() + 395 * DAY), r   # no suma dos veces
assert act('tallerz9', m1)['error'] == 'usado'                          # código de otro taller
assert lic('tallerz9')['status'] == 'vencida' and lic('tallerz9')['tries'] == 4
print('e código repetido no suma; código ajeno no sirve y cuenta como intento')

# ---- (c) 5 intentos fallidos bloquean
for i in range(3): assert act('tallerz9', 'MT-AAAA-BBBB-CCCC')['error'] == 'codigo'
assert lic('tallerz9')['tries'] == 1
assert act('tallerz9', 'MT-AAAA-BBBB-CCCD')['error'] == 'bloqueado'        # el quinto
good = new_code(30, 'para z9')
assert act('tallerz9', good)['error'] == 'bloqueado'                      # ya ni el bueno entra
assert sql("select used_by from app.activation_codes where note='para z9'") == [(None,)]   # y no se gasta
sql("select app.unblock_codes('tallerz9')")                               # el dueño lo desbloquea
r = act('tallerz9', good); assert r['ok'] and r['license']['tries'] == 5, r
r = act('tallera1', 'MT-AAAA-BBBB-CCCC'); assert r['license']['tries'] == 4
assert act('tallera1', new_code(30))['license']['tries'] == 5             # un acierto reinicia los intentos
print('c 5 intentos fallidos bloquean; el dueño puede desbloquear')

# ---- (e) escritura con prueba vencida: el servidor no guarda, pero no se pierde
m = lambda i, n, role: {'id': i, 'name': n, 'role': role, 'weights': [1, 1, 1], 'sales': False, 'pin': h(i * 4)}
reg('nube01', '573111111111')
r = call('tm_create_team', {'p_shop': 'nube01', 'p_members': [m('aaaa', 'Ana', 'admin'), m('bbbb', 'Luis', 'tecnico')]})
assert r['ok'] and sql("select shop_id from app.teams") == [('nube01',)]; C = r['code']
A, B = [call('tm_login', {'p_code': C, 'p_member': i, 'p_pin': h(i * 4)})['token'] for i in ['aaaa', 'bbbb']]
sync = lambda t, ch=(), since=0: call('tm_sync', {'p_token': t, 'p_changes': list(ch), 'p_since': since})
ch = lambda s, i, d: {'store': s, 'id': i, 'data': d, 'base_rev': 0, 'deleted': False}
r = sync(A, [ch('orders', 'o1', {'priceCents': 100})])
assert r['applied'] and not r['held'] and r['license']['status'] == 'prueba' and r['license']['shop'] == 'nube01', r
shift('nube01', 16)
r = sync(B, [ch('orders', 'o2', {'priceCents': 200}), ch('log', 'l9', {'text': 'x'})])
assert r['held'] and not r['applied'] and not r['rejected'] and r['license']['status'] == 'vencida', r
assert [x['id'] for x in r['rows']] == ['o1']                             # puede seguir viendo
assert sql("select count(*) from app.records where id in ('o2','l9')") == [(0,)]
assert not sync(A)['held']                                                 # solo mirar no es "retenido"
assert act('nube01', new_code(30))['license']['status'] == 'activa'
assert sync(B, [ch('orders', 'o2', {'priceCents': 200})])['applied']      # lo retenido sube al activar
shift('nube01', 31); assert sync(A, [ch('orders', 'o3', {'priceCents': 1})])['held']   # vencido el mes pagado, igual
print('e escritura con prueba o mes vencido: retenida, sube al renovar')

# ---- nadie de afuera puede leer licencias ni códigos, crearlos ni desbloquear
with psycopg.connect(DSN) as db:
    db.execute('set role anon')
    for q in ['select * from app.licenses', 'select * from app.activation_codes', "select app.new_activation_code(30, 'x')", "select app.unblock_codes('x')"]:
        try: db.execute(q); raise SystemExit('PERMITE: ' + q)
        except psycopg.errors.InsufficientPrivilege: db.rollback(); db.execute('set role anon')
print('LICENCIA OK')
