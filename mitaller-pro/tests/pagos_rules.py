# Pagos dentro de la app (comprobante → el dueño aprueba o rechaza) y borrar cuenta (el taller o el dueño). Antes: ./server/local_reset.sh
import sys, time, uuid, psycopg
sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent)); from mockapi import call, DSN, new_team
now = lambda: int(time.time() * 1000); DAY = 864e5; MIN = 60e3
def sql(q, *a):
    with psycopg.connect(DSN) as db:
        cur = db.execute(q, a); return cur.fetchall() if cur.description else None
OWNER, OTHER = str(uuid.uuid4()), str(uuid.uuid4())
sql('insert into app.owners (user_id, note) values (%s, %s)', OWNER, 'dueño de prueba')
adm = lambda fn, body=None, user=OWNER: call(fn, body or {}, user)
FOTO = 'data:image/jpeg;base64,' + 'A' * 4000
def reg(shop, phone, email=None): return call('tm_register', {'p_shop': shop, 'p_phone': phone, 'p_name': 'Taller ' + shop, **({'p_email': email, 'p_pass': 'clave123'} if email else {})})
reg('pago0001', '573002220001', 'uno@ejemplo.com'); reg('pago0002', '573002220002')

# ---- permisos del panel
for fn, body in [('tm_admin_payments', {}), ('tm_admin_payment', {'p_id': 1}), ('tm_admin_pay_review', {'p_id': 1, 'p_ok': True}), ('tm_admin_pay_methods', {}),
                 ('tm_admin_pay_method_save', {'p_id': None, 'p_name': 'X', 'p_details': 'y'}), ('tm_admin_pay_method_delete', {'p_id': 1}), ('tm_admin_delete', {'p_shop': 'pago0001'})]:
    try: call(fn, body); raise SystemExit(f'anon pudo llamar {fn}')
    except psycopg.errors.InsufficientPrivilege: pass
    assert call(fn, body, OTHER) == {'ok': False, 'error': 'permiso'}, fn
for t in ['pay_methods', 'payments', 'used_phones']:
    try:
        with psycopg.connect(DSN) as c: c.execute('set role anon'); c.execute(f'select * from app.{t}'); raise SystemExit('anon leyó ' + t)
    except psycopg.errors.InsufficientPrivilege: pass
print('a permisos: la app no entra a las funciones del panel ni lee las tablas')

# ---- datos de pago: el dueño los pone, el taller solo ve los activos
assert call('tm_pay_info', {})['methods'] == []
adm('tm_admin_pay_method_save', {'p_id': None, 'p_name': 'Nequi', 'p_details': '300 000 0000\nA nombre de Mi Taller'})
r = adm('tm_admin_pay_method_save', {'p_id': None, 'p_name': 'Binance', 'p_details': 'Pay ID 123'})
binance = [m for m in r['methods'] if m['name'] == 'Binance'][0]['id']
adm('tm_admin_pay_method_save', {'p_id': None, 'p_name': 'Viejo', 'p_details': 'ya no', 'p_active': False})
assert adm('tm_admin_pay_method_save', {'p_id': None, 'p_name': '  ', 'p_details': ''})['error'] == 'nombre'
assert [m['name'] for m in call('tm_pay_info', {})['methods']] == ['Nequi', 'Binance']
adm('tm_admin_pay_method_save', {'p_id': binance, 'p_name': 'Binance USDT', 'p_details': 'Pay ID 456', 'p_active': True})
assert call('tm_pay_info', {})['methods'][1] == {'id': binance, 'name': 'Binance USDT', 'details': 'Pay ID 456'}
print('b datos de pago: se crean, se editan y la app solo ve los activos')

# ---- subir comprobante
bad = lambda **k: call('tm_pay_submit', {'p_shop': 'pago0001', 'p_days': 30, 'p_price': '10 US$', 'p_method': 'Nequi', 'p_reference': 'R1', 'p_proof': FOTO, **k})['error']
assert bad(p_shop='noexiste') == 'taller' and bad(p_days=999) == 'plan'
assert bad(p_proof='hola') == 'foto' and bad(p_proof='data:text/html;base64,AAAA') == 'foto' and bad(p_proof='data:image/jpeg;base64,' + 'A' * 1300000) == 'foto'
assert call('tm_pay_status', {'p_shop': 'pago0001'})['payment'] is None
r = call('tm_pay_submit', {'p_shop': 'pago0001', 'p_days': 30, 'p_price': '10 US$', 'p_method': 'Nequi', 'p_reference': 'R1', 'p_proof': FOTO})
assert r['ok'] and r['payment']['status'] == 'pendiente' and 3500e3 < r['payment']['wait_ms'] <= 3600e3, r
pid = r['payment']['id']
assert bad() == 'pendiente'  # uno a la vez
assert 'proof' not in r['payment'] and 'proof' not in call('tm_pay_status', {'p_shop': 'pago0001'})['payment']  # la foto no vuelve a la app
# pasada 1 hora: wait_ms en 0 (la app muestra WhatsApp)
sql("update app.payments set created_at = now() - interval '61 minutes' where id = %s", pid)
assert call('tm_pay_status', {'p_shop': 'pago0001'})['payment']['wait_ms'] == 0
print('c comprobante: validado, uno pendiente a la vez, la foto no vuelve, a la hora se habilita WhatsApp')

# ---- el panel lo ve y lo aprueba: suma 30 días desde el final de la prueba
r = adm('tm_admin_list'); assert r['pending'] == 1 and {s['shop']: s for s in r['shops']}['pago0001']['pending'], r
r = adm('tm_admin_payments'); assert r['pending'] == 1 and r['payments'][0]['name'] == 'Taller pago0001' and r['payments'][0]['email'] == 'uno@ejemplo.com' and 'proof' not in r['payments'][0], r
assert adm('tm_admin_payment', {'p_id': pid})['payment']['proof'] == FOTO
before = call('tm_license', {'p_shop': 'pago0001'})['license']['ends']
r = adm('tm_admin_pay_review', {'p_id': pid, 'p_ok': True, 'p_note': ''}); assert r['ok'] and r['shop']['status'] == 'activa' and r['shop']['last']['action'] == 'pago', r
l = call('tm_license', {'p_shop': 'pago0001'})['license']
assert abs(l['ends'] - (before + 30 * DAY)) < MIN and l['status'] == 'activa', l
assert adm('tm_admin_pay_review', {'p_id': pid, 'p_ok': True})['error'] == 'revisado'  # no se aprueba dos veces
st = call('tm_pay_status', {'p_shop': 'pago0001'})
assert st['payment']['status'] == 'aprobado' and st['license']['status'] == 'activa'
assert adm('tm_admin_payments')['pending'] == 0 and adm('tm_admin_payments', {'p_status': 'revisados'})['payments'][0]['status'] == 'aprobado'
print('d aprobar: suma los días del plan, una sola vez, y queda en el historial')

# ---- rechazar: el taller ve la razón y puede volver a enviar
pid2 = call('tm_pay_submit', {'p_shop': 'pago0002', 'p_days': 365, 'p_price': '70 US$', 'p_method': 'Binance USDT', 'p_reference': '', 'p_proof': FOTO})['payment']['id']
adm('tm_admin_pay_review', {'p_id': pid2, 'p_ok': False, 'p_note': 'No llegó el pago'})
st = call('tm_pay_status', {'p_shop': 'pago0002'})
assert st['payment']['status'] == 'rechazado' and st['payment']['note'] == 'No llegó el pago' and st['license']['status'] == 'prueba', st
assert call('tm_pay_submit', {'p_shop': 'pago0002', 'p_days': 365, 'p_price': '70 US$', 'p_method': 'Nequi', 'p_reference': 'R2', 'p_proof': FOTO})['ok']
for i in range(3): sql("update app.payments set status = 'rechazado' where shop_id = 'pago0002'"); call('tm_pay_submit', {'p_shop': 'pago0002', 'p_days': 30, 'p_price': '', 'p_method': '', 'p_reference': '', 'p_proof': FOTO})
sql("update app.payments set status = 'rechazado' where shop_id = 'pago0002'")
assert call('tm_pay_submit', {'p_shop': 'pago0002', 'p_days': 30, 'p_price': '', 'p_method': '', 'p_reference': '', 'p_proof': FOTO})['error'] == 'ocupado'  # máximo 5 al día
print('e rechazar: el taller ve la razón, puede reenviar, máximo 5 al día')

# ---- borrar cuenta desde la app: con contraseña; borra todo y el WhatsApp no repite prueba
code = new_team('borra001', [{'id': 'adm1', 'name': 'Ana', 'role': 'admin', 'pin': '1234'}], phone='573002220009')
call('tm_register', {'p_shop': 'borra001', 'p_phone': '573002220009', 'p_email': 'borra@ejemplo.com', 'p_pass': 'clave123'})
tok = call('tm_login', {'p_code': code, 'p_member': 'adm1', 'p_pin': '1234'})['token']
assert call('tm_sync', {'p_token': tok, 'p_changes': [{'store': 'orders', 'id': 'o1', 'data': {'id': 'o1'}, 'base': None}], 'p_since': 0})['ok']
call('tm_pay_submit', {'p_shop': 'borra001', 'p_days': 30, 'p_price': '', 'p_method': '', 'p_reference': '', 'p_proof': FOTO})
assert call('tm_delete_account', {'p_email': 'borra@ejemplo.com', 'p_pass': 'mala'})['error'] == 'clave'
assert call('tm_delete_account', {'p_email': 'borra@ejemplo.com', 'p_pass': 'clave123'})['ok']
team = sql("select count(*) from app.teams where shop_id = 'borra001'")[0][0]
left = sql("""select (select count(*) from app.licenses where shop_id = 'borra001') + (select count(*) from app.accounts where shop_id = 'borra001')
  + (select count(*) from app.payments where shop_id = 'borra001') + (select count(*) from app.license_log where shop_id = 'borra001') + %s
  + (select count(*) from app.members m where not exists (select 1 from app.teams t where t.id = m.team_id))
  + (select count(*) from app.records r where not exists (select 1 from app.teams t where t.id = r.team_id))""", team)[0][0]
assert left == 0, left
assert call('tm_sync', {'p_token': tok, 'p_changes': [], 'p_since': 0})['ok'] is False  # los otros teléfonos quedan fuera
assert call('tm_sign_in', {'p_email': 'borra@ejemplo.com', 'p_pass': 'clave123'})['error'] == 'clave'
assert sql("select count(*) from app.used_phones")[0][0] == 1 and sql("select count(*) from app.licenses where phone = '573002220009'")[0][0] == 0
r = reg('borra002', '573002220009', 'borra@ejemplo.com'); assert r['ok'] and r['license']['status'] == 'vencida' and not r['license']['trial'], r  # sin otra prueba
print('f borrar desde la app: pide contraseña, borra todo, saca a los otros teléfonos, el WhatsApp no repite prueba')

# ---- borrar desde el panel
assert adm('tm_admin_delete', {'p_shop': 'pago0002'})['ok']
assert adm('tm_admin_delete', {'p_shop': 'pago0002'})['error'] == 'taller'
assert 'pago0002' not in [s['shop'] for s in adm('tm_admin_list')['shops']]
print('g borrar desde el panel')
print('PAGOS OK')
