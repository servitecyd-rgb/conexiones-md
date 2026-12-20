# Panel del dueño en el navegador, contra la base local (talleres inventados). Capturas en /tmp/panel.
# Antes: ./server/local_reset.sh
import sys, json, uuid, pathlib, psycopg
from playwright.sync_api import sync_playwright
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE)); from mockapi import call, DSN
OUT = pathlib.Path('/tmp/panel'); OUT.mkdir(exist_ok=True)
PAGE = (HERE.parent / 'admin' / 'index.html').read_text()
OWNER, STRANGER = str(uuid.uuid4()), str(uuid.uuid4()); EMAIL, CODE = 'dueno@ejemplo.com', '123456'
def sql(q, *a):
    with psycopg.connect(DSN) as db: db.execute(q, a)
sql('insert into app.owners (user_id) values (%s)', OWNER)
adm = lambda fn, body=None: call(fn, body or {}, OWNER)

# Talleres de ejemplo (nombres inventados)
demo = [('demo0001', '573001000001', 'Celulares El Rayo'), ('demo0002', '573001000002', 'Moto Taller Los Pinos'),
        ('demo0003', '573001000003', 'TecniPC Express'), ('demo0004', '573001000004', 'Frío Total Aires'),
        ('demo0005', '573001000005', 'Bici Servicio Ruta 7'), ('demo0006', '573001000006', 'Electro Hogar Don Luis')]
for shop, ph, name in demo: call('tm_register', {'p_shop': shop, 'p_phone': ph, 'p_name': name, 'p_email': shop + '@ejemplo.com', 'p_pass': 'clave123'})
code = adm('tm_admin_new_code', {'p_days': 365, 'p_kind': 'venta', 'p_note': 'Pagó anual por Nequi'})['code']
assert call('tm_activate', {'p_shop': 'demo0001', 'p_code': code})['ok']
adm('tm_admin_gift', {'p_shop': 'demo0003', 'p_days': 30, 'p_note': 'Ganó el concurso de diciembre'})
adm('tm_admin_lifetime', {'p_shop': 'demo0004', 'p_on': True, 'p_note': 'Trabaja conmigo'})
sql("update app.licenses set trial_started_at = now() - interval '20 days' where shop_id = 'demo0005'")
sql("update app.licenses set trial_started_at = now() - interval '9 days' where shop_id in ('demo0002', 'demo0006')")
call('tm_create_team', {'p_shop': 'demo0001', 'p_members': [{'id': 'jefe0001', 'name': 'Jefe', 'role': 'admin', 'pin': '1234'}, {'id': 'tecn0001', 'name': 'Ana', 'role': 'tecnico', 'pin': '4321'}]})

calls, sent, pw = [], [], {}
def api(route):
    req = route.request; path = req.url.split('.supabase.co')[1]
    b = json.loads(req.post_data or '{}')
    if path.startswith('/auth/v1/otp'):
        sent.append((b['email'], req.url)); return route.fulfill(json={})
    if path.startswith('/auth/v1/verify'):
        if b.get('token') != CODE or b.get('type') != 'email': return route.fulfill(status=403, json={'error_code': 'otp_expired', 'msg': 'Token has expired or is invalid'})
        who = OWNER if b['email'] == EMAIL else STRANGER
        return route.fulfill(json={'access_token': 't-' + who, 'refresh_token': 'r-' + who, 'expires_in': 3600})
    if path.startswith('/auth/v1/user') and req.method == 'PUT':
        who = req.headers.get('authorization', '').split('t-', 1)[1]; pw[who] = b['password']; return route.fulfill(json={'id': who})
    if path.startswith('/auth/v1/token?grant_type=password'):
        who = OWNER if b['email'] == EMAIL else STRANGER
        if pw.get(who) != b['password']: return route.fulfill(status=400, json={'error_code': 'invalid_credentials', 'msg': 'Invalid login credentials'})
        return route.fulfill(json={'access_token': 't-' + who, 'refresh_token': 'r-' + who, 'expires_in': 3600})
    if path.startswith('/auth/v1/token'):
        who = b.get('refresh_token', '')[2:]; return route.fulfill(json={'access_token': 't-' + who, 'refresh_token': 'r-' + who, 'expires_in': 3600})
    fn = path.split('/rpc/')[1]; tok = req.headers.get('authorization', '')
    user = tok.split('t-', 1)[1] if tok.startswith('Bearer t-') else None
    calls.append(fn)
    try: route.fulfill(json=call(fn, json.loads(req.post_data or '{}'), user))
    except psycopg.errors.InsufficientPrivilege: route.fulfill(status=401, json={'message': 'permission denied'})

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 400, 'height': 860}, device_scale_factor=2)
    pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.route('https://gdbpenudhqzubfhilicl.supabase.co/**', api)
    pg.route('https://panel.mitaller.test/', lambda r: r.fulfill(body=PAGE, content_type='text/html'))
    pg.goto('https://panel.mitaller.test/')
    # alguien con sesión que no es dueño: no entra
    pg.fill('#email', 'otro@ejemplo.com'); pg.click('#loginBtn'); pg.wait_for_selector('#otp'); pg.fill('#otp', CODE); pg.click('#loginBtn')
    pg.wait_for_selector('#loginErr:has-text("no es dueño")'); assert pg.locator('#app').is_hidden()
    pg.fill('#email', EMAIL); pg.screenshot(path=OUT / '1-entrar.png'); pg.click('#loginBtn')
    pg.wait_for_selector('#otp'); assert sent[-1][0] == EMAIL and 'redirect_to=https%3A%2F%2Fpanel.mitaller.test%2F' in sent[-1][1], sent
    pg.fill('#otp', '000000'); pg.click('#loginBtn'); pg.wait_for_selector('#loginErr:has-text("no es correcto")')
    pg.fill('#otp', CODE); pg.screenshot(path=OUT / '1b-codigo.png'); pg.click('#loginBtn')
    pg.wait_for_selector('.card'); assert pg.locator('.card').count() == 6
    chip = lambda k: pg.locator(f'[data-filter={k}] b').inner_text()
    assert [chip(k) for k in ('todos', 'pagando', 'prueba', 'regalo', 'vida', 'vencida')] == ['6', '1', '2', '1', '1', '1']
    pg.screenshot(path=OUT / '2-talleres.png')
    pg.click('[data-filter=vencida]'); assert pg.locator('.card').count() == 1 and 'Bici' in pg.locator('.card').inner_text()
    pg.click('[data-filter=todos]'); pg.fill('#q', 'pinos'); assert pg.locator('.card').count() == 1
    pg.fill('#q', ''); pg.locator('#q').dispatch_event('input')
    # regalar un mes al vencido
    pg.click('text=Bici Servicio Ruta 7'); pg.wait_for_selector('dialog[open]')
    pg.screenshot(path=OUT / '3-detalle-vencido.png')
    pg.fill('#note', 'Concurso de Instagram'); pg.click('[data-gift="30"]')
    pg.wait_for_selector('dialog[open] .pill.s-regalo'); pg.wait_for_selector('dialog[open] >> text=Regalo: 1 mes · Concurso de Instagram')
    pg.screenshot(path=OUT / '4-regalo-hecho.png')
    # contraseña temporal para el cliente que olvidó la suya
    pg.click('[data-pass]'); pg.wait_for_selector('#tmpPass b'); tmp = pg.locator('#tmpPass b').inner_text()
    assert call('tm_sign_in', {'p_email': 'demo0005@ejemplo.com', 'p_pass': tmp})['ok'] and not call('tm_sign_in', {'p_email': 'demo0005@ejemplo.com', 'p_pass': 'clave123'})['ok']
    pg.screenshot(path=OUT / '4b-clave-temporal.png', full_page=True)
    pg.click('[data-close]')
    # de por vida: dar y quitar
    pg.click('text=Moto Taller Los Pinos'); pg.click('text=Dar licencia de por vida'); pg.wait_for_selector('dialog[open] .pill.s-vida')
    pg.screenshot(path=OUT / '5-de-por-vida.png')
    pg.click('text=Quitar de por vida'); pg.wait_for_selector('dialog[open] .pill.s-prueba'); pg.click('[data-close]')
    # códigos
    pg.click('[data-tab=codigos]'); pg.click('[data-days="180"]'); pg.click('[data-kind=regalo]'); pg.fill('#cnote', 'Ganador sorteo enero'); pg.click('#mk')
    pg.wait_for_selector('.codebox b'); newc = pg.locator('.codebox b').inner_text()
    assert newc.startswith('MT-') and pg.locator('text=Usado por Celulares El Rayo').count() == 1
    pg.wait_for_selector('.toast', state='detached'); pg.screenshot(path=OUT / '6-codigos.png', full_page=True)
    # el código nuevo funciona en un taller
    a = call('tm_activate', {'p_shop': 'demo0006', 'p_code': newc}); assert a['ok'] and a['days'] == 180
    # nombre con HTML no se ejecuta
    call('tm_register', {'p_shop': 'demo0007', 'p_phone': '573001000007', 'p_name': '<img src=x onerror=alert(1)>Taller'})
    pg.click('[data-tab=talleres]'); pg.click('#reload'); pg.wait_for_selector('text=<img src=x onerror=alert(1)>Taller')
    pg.click('#logout'); pg.wait_for_selector('#loginForm')
    # entrar con el enlace del correo (Supabase vuelve con la sesión después del #)
    pg.goto('about:blank'); pg.goto(f'https://panel.mitaller.test/#access_token=t-{OWNER}&refresh_token=r-{OWNER}&expires_in=3600&token_type=bearer&type=magiclink')
    pg.wait_for_selector('.card'); assert '#' not in pg.url
    # crear contraseña y entrar con ella, sin correo
    pg.click('#setPass'); pg.fill('#np', 'corta'); pg.fill('#np2', 'corta'); pg.click('#pSave'); pg.wait_for_selector('#pErr:has-text("Mínimo")')
    pg.fill('#np', 'MiPanel2026!'); pg.fill('#np2', 'MiPanel2026!'); pg.screenshot(path=OUT / '7-poner-clave.png'); pg.click('#pSave'); pg.wait_for_selector('text=Contraseña guardada')
    assert pw[OWNER] == 'MiPanel2026!'
    pg.click('#logout'); n = len(sent)
    pg.fill('#email', EMAIL); pg.fill('#pass', 'mala'); assert pg.inner_text('#loginBtn') == 'Entrar'
    pg.click('#loginBtn'); pg.wait_for_selector('#loginErr:has-text("incorrectos")')
    pg.fill('#pass', 'MiPanel2026!'); pg.screenshot(path=OUT / '8-entrar-con-clave.png'); pg.click('#loginBtn'); pg.wait_for_selector('.card')
    assert len(sent) == n, 'no debe mandar correo'
    pg.click('#logout'); pg.goto('about:blank'); pg.goto('https://panel.mitaller.test/#error=access_denied&error_code=otp_expired&error_description=x')
    pg.wait_for_selector('#loginErr:has-text("venció")')
    b.close()
assert not errors, errors
print('PANEL NAVEGADOR OK')
