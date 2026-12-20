# Panel del dueño: regalos (15/30/180/365 días), de por vida (dar y quitar), códigos de venta y regalo, permisos.
# Antes: ./server/local_reset.sh
import sys, time, uuid, psycopg
sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent)); from mockapi import call, DSN
now = lambda: int(time.time() * 1000); DAY = 864e5; MIN = 60e3
near = lambda a, b: abs(a - b) < MIN
def sql(q, *a):
    with psycopg.connect(DSN) as db:
        cur = db.execute(q, a); return cur.fetchall() if cur.description else None
OWNER, OTHER = str(uuid.uuid4()), str(uuid.uuid4())
sql('insert into app.owners (user_id, note) values (%s, %s)', OWNER, 'dueño de prueba')
adm = lambda fn, body=None, user=OWNER: call(fn, body or {}, user)
def lic(shop): return call('tm_license', {'p_shop': shop})['license']
def reg(shop, phone): return call('tm_register', {'p_shop': shop, 'p_phone': phone, 'p_name': 'Taller ' + shop})

reg('panel01', '573001110001'); reg('panel02', '573001110002'); reg('panel03', '573001110003')

# ---- permisos: la app (anon) no puede llamar el panel; un usuario con sesión que no es dueño, tampoco
for fn, body in [('tm_admin_list', {}), ('tm_admin_gift', {'p_shop': 'panel01', 'p_days': 365}), ('tm_admin_lifetime', {'p_shop': 'panel01', 'p_on': True}),
                 ('tm_admin_new_code', {'p_days': 30}), ('tm_admin_codes', {}), ('tm_admin_shop', {'p_shop': 'panel01'}), ('tm_admin_unblock', {'p_shop': 'panel01'})]:
    try: call(fn, body); raise SystemExit(f'anon pudo llamar {fn}')
    except psycopg.errors.InsufficientPrivilege: pass
    r = call(fn, body, OTHER); assert r == {'ok': False, 'error': 'permiso'}, (fn, r)
assert lic('panel01')['status'] == 'prueba' and not lic('panel01')['paid']
print('a permisos: la app y un usuario cualquiera no entran al panel')

# ---- lista
r = adm('tm_admin_list'); assert r['ok'] and len(r['shops']) == 3, r
s = {x['shop']: x for x in r['shops']}['panel01']
assert s['status'] == 'prueba' and s['phone'] == '573001110001' and s['name'] == 'Taller panel01' and not s['team'] and s['last'] is None, s
print('b lista de talleres con estado, WhatsApp y nombre')

# ---- regalos: se suman al final de la prueba
end0 = lic('panel01')['ends']
r = adm('tm_admin_gift', {'p_shop': 'panel01', 'p_days': 30, 'p_note': 'Concurso diciembre'}); assert r['ok'], r
L = lic('panel01'); assert L['status'] == 'activa' and L['paid'] and near(L['ends'], end0 + 30 * DAY), L
for d in (15, 180, 365):
    before = lic('panel01')['ends']; assert adm('tm_admin_gift', {'p_shop': 'panel01', 'p_days': d})['ok']
    assert near(lic('panel01')['ends'], before + d * DAY)
assert adm('tm_admin_gift', {'p_shop': 'panel01', 'p_days': 7}) == {'ok': False, 'error': 'dias'}
assert adm('tm_admin_gift', {'p_shop': 'noexiste9', 'p_days': 30}) == {'ok': False, 'error': 'taller'}
r = adm('tm_admin_shop', {'p_shop': 'panel01'})
assert [g['days'] for g in r['log']] == [365, 180, 15, 30] and r['log'][-1]['note'] == 'Concurso diciembre' and r['shop']['last']['kind'] == 'regalo', r
print('c regalos de 15, 30, 180 y 365 días: se suman; otros números no')

# ---- de por vida: se da y se quita; al quitar vuelve a lo que tenía
ends_before = lic('panel02')['ends']
r = adm('tm_admin_lifetime', {'p_shop': 'panel02', 'p_on': True, 'p_note': 'Trabaja conmigo'}); assert r['ok'] and r['shop']['status'] == 'vida', r
L = lic('panel02'); assert L['lifetime'] and L['status'] == 'activa' and L['paid'] and L['ends'] == 253402300799000, L
sql("update app.licenses set trial_started_at = trial_started_at - interval '40 days' where shop_id = 'panel02'")  # pasa el tiempo
assert lic('panel02')['status'] == 'activa'
# con de por vida puede escribir en la nube
code = call('tm_create_team', {'p_shop': 'panel02', 'p_members': [{'id': 'jefe0001', 'name': 'Jefe', 'role': 'admin', 'pin': '1234'}]})['code']
tok = call('tm_login', {'p_code': code, 'p_member': 'jefe0001', 'p_pin': '1234'})['token']
w = call('tm_sync', {'p_token': tok, 'p_changes': [{'store': 'orders', 'id': 'o1', 'data': {'n': 1}, 'base_rev': 0}], 'p_since': 0})
assert not w['held'] and len(w['applied']) == 1 and w['license']['lifetime'], w
r = adm('tm_admin_lifetime', {'p_shop': 'panel02', 'p_on': False, 'p_note': 'Ya no trabaja conmigo'}); assert r['ok'] and r['shop']['status'] == 'vencida', r
L = lic('panel02'); assert not L['lifetime'] and L['status'] == 'vencida', L
w = call('tm_sync', {'p_token': tok, 'p_changes': [{'store': 'orders', 'id': 'o2', 'data': {'n': 2}, 'base_rev': 0}], 'p_since': 0})
assert w['held'] and w['applied'] == [], w
# un regalo guardado antes de "de por vida" no se pierde al quitarlo
adm('tm_admin_gift', {'p_shop': 'panel03', 'p_days': 30}); e3 = lic('panel03')['ends']
adm('tm_admin_lifetime', {'p_shop': 'panel03', 'p_on': True}); adm('tm_admin_lifetime', {'p_shop': 'panel03', 'p_on': False})
assert lic('panel03')['ends'] == e3 and lic('panel03')['status'] == 'activa'
assert [g['action'] for g in adm('tm_admin_shop', {'p_shop': 'panel02'})['log']] == ['quitar_vida', 'vida']
print('d de por vida: escribe sin límite; al quitarlo vuelve a lo que tenía (o queda vencido)')

# ---- códigos de venta y de regalo, con los nuevos plazos
r = adm('tm_admin_new_code', {'p_days': 180, 'p_kind': 'regalo', 'p_note': 'Ganador concurso'}); assert r['ok'] and r['code'].startswith('MT-'), r
reg('panel04', '573001110004'); e4 = lic('panel04')['ends']
a = call('tm_activate', {'p_shop': 'panel04', 'p_code': r['code']}); assert a['ok'] and a['days'] == 180 and near(a['license']['ends'], e4 + 180 * DAY), a
v = adm('tm_admin_new_code', {'p_days': 30, 'p_kind': 'venta', 'p_note': 'Pagó Nequi'})['code']
assert call('tm_activate', {'p_shop': 'panel01', 'p_code': v})['ok']
assert adm('tm_admin_new_code', {'p_days': 60})['error'] == 'datos' and adm('tm_admin_new_code', {'p_days': 30, 'p_kind': 'gratis'})['error'] == 'datos'
c = adm('tm_admin_codes')['codes']; assert [(x['days'], x['kind'], x['used_by']) for x in c] == [(30, 'venta', 'panel01'), (180, 'regalo', 'panel04')], c
assert all('code' not in x and 'code_hash' not in x for x in c)  # el panel nunca ve los códigos guardados
shops = {x['shop']: x for x in adm('tm_admin_list')['shops']}
assert shops['panel01']['last']['kind'] == 'venta' and shops['panel04']['last']['kind'] == 'regalo'
print('e códigos de venta y de regalo (15/30/180/365); el panel sabe quién pagó')

# ---- desbloquear tras 5 intentos fallidos
for _ in range(5): call('tm_activate', {'p_shop': 'panel03', 'p_code': 'MT-AAAA-BBBB-CCCC'})
assert {x['shop']: x for x in adm('tm_admin_list')['shops']}['panel03']['blocked']
r = adm('tm_admin_unblock', {'p_shop': 'panel03'}); assert r['ok'] and not r['shop']['blocked'] and lic('panel03')['tries'] == 5
print('f desbloquear códigos de un taller')
print('PANEL OK')
