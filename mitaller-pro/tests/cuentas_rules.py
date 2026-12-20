# Cuenta del taller (correo y contraseña, sin verificación): registro, entrar desde otro teléfono, bloqueo, cambio y contraseña temporal.
# Antes: ./server/local_reset.sh
import sys, uuid, psycopg
sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent)); from mockapi import call, DSN
def sql(q, *a):
    with psycopg.connect(DSN) as db:
        cur = db.execute(q, a); return cur.fetchall() if cur.description else None
reg = lambda shop, phone, email=None, pw=None: call('tm_register', {'p_shop': shop, 'p_phone': phone, 'p_name': 'Taller ' + shop,
                                                                     **({'p_email': email, 'p_pass': pw} if email is not None else {})})
sign = lambda e, p: call('tm_sign_in', {'p_email': e, 'p_pass': p})

# ---- registro con cuenta
r = reg('cuenta01', '573002220001', '  Juan@Correo.com ', 'secreta1'); assert r['ok'] and r['email'] == 'juan@correo.com' and r['license']['status'] == 'prueba', r
h = sql("select pass_hash from app.accounts where email = 'juan@correo.com'")[0][0]; assert h.startswith('$2') and 'secreta1' not in h
assert reg('cuenta01', '573002220001', 'juan@correo.com', 'secreta1')['ok']  # reintento: no falla ni duplica
assert reg('cuenta02', '573002220002', 'JUAN@correo.com', 'otraclave') == {'ok': False, 'error': 'correo_existe'}
assert not sql("select 1 from app.licenses where shop_id = 'cuenta02'")  # no se creó el taller
assert reg('cuenta02', '573002220002', 'no-es-correo', 'secreta1')['error'] == 'correo'
assert reg('cuenta02', '573002220002', 'ana@correo.com', '123')['error'] == 'clave'
assert reg('cuenta03', '573002220003')['ok'] and reg('cuenta03', '573002220003')['email'] is None  # sin cuenta (talleres viejos)
print('a registro con correo y contraseña; un correo, un taller')

# ---- entrar sin nube: devuelve el taller y su licencia, sin código
s = sign('JUAN@correo.com ', 'secreta1')
assert s['ok'] and s['shop'] == 'cuenta01' and s['name'] == 'Taller cuenta01' and s['phone'] == '573002220001' and not s['team'] and s['code'] is None, s
assert s['license']['status'] == 'prueba'
for bad in [('juan@correo.com', 'mala'), ('nadie@correo.com', 'secreta1')]: assert sign(*bad) == {'ok': False, 'error': 'clave'}
print('b entrar desde otro teléfono (sin nube): recupera su taller y su licencia')

# ---- con nube: código nuevo, el viejo deja de servir, los teléfonos conectados siguen
old = call('tm_create_team', {'p_shop': 'cuenta01', 'p_members': [{'id': 'jefe0001', 'name': 'Jefe', 'role': 'admin', 'pin': 'h1234'}]})['code']
tok = call('tm_login', {'p_code': old, 'p_member': 'jefe0001', 'p_pin': 'h1234'})['token']
s = sign('juan@correo.com', 'secreta1'); assert s['team'] and s['code'] and s['code'] != old and s['members'][0]['id'] == 'jefe0001', s
assert call('tm_connect', {'p_code': old})['ok'] is False and call('tm_connect', {'p_code': s['code']})['ok']
assert call('tm_sync', {'p_token': tok, 'p_changes': [], 'p_since': 0})['ok']
assert call('tm_login', {'p_code': s['code'], 'p_member': 'jefe0001', 'p_pin': 'h1234'})['ok']
print('c con nube: se une con un código nuevo y entra con su PIN; los otros teléfonos siguen')

# ---- 5 intentos fallidos bloquean 15 minutos (aunque luego ponga la buena)
for _ in range(5): assert sign('juan@correo.com', 'mala')['error'] == 'clave'
assert sign('juan@correo.com', 'secreta1')['error'] == 'bloqueado'
sql("update app.accounts set locked_until = now() - interval '1 minute' where email = 'juan@correo.com'")
assert sign('juan@correo.com', 'secreta1')['ok']
print('d 5 contraseñas malas bloquean 15 minutos')

# ---- cambiar contraseña
ch = lambda o, n: call('tm_change_pass', {'p_email': 'juan@correo.com', 'p_old': o, 'p_new': n})
assert ch('mala', 'nueva123') == {'ok': False, 'error': 'clave'} and ch('secreta1', '12') == {'ok': False, 'error': 'clave_nueva'}
assert ch('secreta1', 'nueva123')['ok'] and sign('juan@correo.com', 'nueva123')['ok'] and not sign('juan@correo.com', 'secreta1')['ok']
print('e cambiar la contraseña con la actual')

# ---- contraseña temporal desde el panel (solo el dueño)
OWNER = str(uuid.uuid4()); sql('insert into app.owners (user_id) values (%s)', OWNER)
try: call('tm_admin_reset_pass', {'p_shop': 'cuenta01'}); raise SystemExit('anon pudo cambiar la contraseña')
except psycopg.errors.InsufficientPrivilege: pass
assert call('tm_admin_reset_pass', {'p_shop': 'cuenta01'}, str(uuid.uuid4()))['error'] == 'permiso'
t = call('tm_admin_reset_pass', {'p_shop': 'cuenta01'}, OWNER); assert t['ok'] and len(t['password']) == 9, t
assert sign('juan@correo.com', t['password'])['ok'] and not sign('juan@correo.com', 'nueva123')['ok']
assert call('tm_admin_reset_pass', {'p_shop': 'cuenta03'}, OWNER)['error'] == 'cuenta'
row = {x['shop']: x for x in call('tm_admin_list', {}, OWNER)['shops']}; assert row['cuenta01']['email'] == 'juan@correo.com' and row['cuenta03']['email'] is None
print('f contraseña temporal desde el panel; el panel ve el correo')
print('CUENTAS OK')
