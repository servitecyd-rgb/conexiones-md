# Un taller no puede ver ni tocar nada de otro. Antes: ./server/local_reset.sh
import sys, hashlib, psycopg
sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent)); from mockapi import call, DSN, new_team
h = lambda p: hashlib.sha256(('conexiones:' + p).encode()).hexdigest()
m = lambda i, n, role='tecnico': {'id': i, 'name': n, 'role': role, 'weights': [1, 1, 1], 'sales': False, 'pin': h(i)}
ch = lambda s, i, d, base=0, dele=False: {'store': s, 'id': i, 'data': d, 'base_rev': base, 'deleted': dele}
sync = lambda t, c=(), since=0: call('tm_sync', {'p_token': t, 'p_changes': list(c), 'p_since': since})
login = lambda code, i: call('tm_login', {'p_code': code, 'p_member': i, 'p_pin': h(i)})

# Dos talleres; a propósito con los MISMOS ids de usuario y de registros
CA = new_team('tallerana', [m('jefe01', 'Ana', 'admin'), m('tec001', 'Luis')], '573001110000')
CB = new_team('tallerbeto', [m('jefe01', 'Beto', 'admin'), m('tec001', 'Luis')], '573002220000')
assert CA != CB
A, B = login(CA, 'jefe01')['token'], login(CB, 'jefe01')['token']
TA = login(CA, 'tec001')['token']
assert [x['name'] for x in call('tm_connect', {'p_code': CA})['members']] == ['Ana', 'Luis']
assert [x['name'] for x in call('tm_connect', {'p_code': CB})['members']] == ['Beto', 'Luis']

# 1. cada uno escribe lo suyo con los mismos ids
assert sync(A, [ch('orders', 'o1', {'cliente': 'de Ana'}), ch('photos', 'f1', {'data': 'foto de Ana'}), ch('movements', 'mv1', {'fund': 'capital', 'amountCents': 900})])['applied']
assert sync(B, [ch('orders', 'o1', {'cliente': 'de Beto'})])['applied']                  # mismo id: no choca ni pisa
rows = lambda t: {(x['store'], x['id']): x['data'] for x in sync(t)['rows']}
assert rows(A)[('orders', 'o1')] == {'cliente': 'de Ana'} and rows(B)[('orders', 'o1')] == {'cliente': 'de Beto'}
assert ('movements', 'mv1') not in rows(B) and len(rows(B)) == 1
print('1 mismos ids en dos talleres: cada uno ve solo lo suyo')

# 2. B no puede borrar ni pisar lo de A, aunque sepa el id y la revisión
rev = [x for x in sync(A)['rows'] if x['id'] == 'o1'][0]['rev']
r = sync(B, [ch('orders', 'o1', None, rev, True)]); assert r['conflicts'] or r['applied']   # afecta solo SU o1
assert rows(A)[('orders', 'o1')] == {'cliente': 'de Ana'}
print('2 borrar o cambiar con el id de otro taller solo afecta al propio')

# 3. fotos: B no lee la de A
assert call('tm_photo', {'p_token': A, 'p_id': 'f1'})['data'] == {'data': 'foto de Ana'}
assert call('tm_photo', {'p_token': B, 'p_id': 'f1'})['data'] is None
print('3 fotos aisladas')

# 4. usuarios: el admin de B no puede cambiar ni desactivar a los de A
r = call('tm_save_member', {'p_token': B, 'p_member': {'id': 'tec001', 'name': 'Luis', 'role': 'tecnico', 'weights': [1, 1, 1], 'active': False}})
assert r['ok'] and [x['active'] for x in r['members'] if x['id'] == 'tec001'] == [False]           # desactivó al SUYO
assert sync(TA)['ok']                                                                              # el Luis de A sigue entrando
assert [x['active'] for x in call('tm_connect', {'p_code': CA})['members'] if x['id'] == 'tec001'] == [True]
print('4 usuarios aislados aunque tengan el mismo id')

# 5. códigos: el de A no entra a usuarios de B; cambiar código
assert login(CA, 'jefe01')['member']['name'] == 'Ana' and login(CB, 'jefe01')['member']['name'] == 'Beto'
assert call('tm_login', {'p_code': CA, 'p_member': 'jefe01', 'p_pin': h('otro')})['error'] == 'pin'
assert call('tm_new_code', {'p_token': TA})['error'] == 'permiso'                                  # un técnico no cambia el código
nc = call('tm_new_code', {'p_token': A})['code']
assert call('tm_connect', {'p_code': CA})['error'] == 'codigo' and call('tm_connect', {'p_code': nc})['ok']
assert sync(A)['ok'] and sync(TA)['ok']                                                            # los conectados siguen
print('5 códigos: cada uno entra solo a su taller; el admin puede cambiarlo')

# 6. código perdido: el dueño genera uno nuevo con el número del taller
with psycopg.connect(DSN) as db: rc = db.execute("select app.reset_team_code('tallerbeto')").fetchone()[0]
assert call('tm_connect', {'p_code': rc})['members'][0]['name'] == 'Beto' and call('tm_connect', {'p_code': CB})['error'] == 'codigo'
print('6 código perdido: el dueño lo repone y el viejo deja de servir')

# 7. nadie de afuera llega a las tablas ni a las funciones internas
with psycopg.connect(DSN) as db:
    db.execute('set role anon')
    for q in ['select * from app.teams', 'select * from app.records', 'select * from app.history', "select app.reset_team_code('x')",
              "select app.new_team_code(1)", "select app.members_json(1)"]:
        try: db.execute(q); raise SystemExit('PERMITE: ' + q)
        except psycopg.errors.InsufficientPrivilege: db.rollback(); db.execute('set role anon')
print('AISLAMIENTO OK')
