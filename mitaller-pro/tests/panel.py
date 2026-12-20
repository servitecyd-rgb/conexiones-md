# Panel del dueño en el navegador, contra la base local (talleres inventados). Capturas en /tmp/panel.
# Antes: ./server/local_reset.sh
import sys, json, uuid, pathlib, psycopg
from playwright.sync_api import sync_playwright
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE)); from mockapi import call, DSN
OUT = pathlib.Path('/tmp/panel'); OUT.mkdir(exist_ok=True)
PAGE = (HERE.parent / 'admin' / 'index.html').read_text()
OWNER = str(uuid.uuid4()); EMAIL, PASS = 'dueno@ejemplo.com', 'clave-de-prueba'
def sql(q, *a):
    with psycopg.connect(DSN) as db: db.execute(q, a)
sql('insert into app.owners (user_id) values (%s)', OWNER)
adm = lambda fn, body=None: call(fn, body or {}, OWNER)

# Talleres de ejemplo (nombres inventados)
demo = [('demo0001', '573001000001', 'Celulares El Rayo'), ('demo0002', '573001000002', 'Moto Taller Los Pinos'),
        ('demo0003', '573001000003', 'TecniPC Express'), ('demo0004', '573001000004', 'Frío Total Aires'),
        ('demo0005', '573001000005', 'Bici Servicio Ruta 7'), ('demo0006', '573001000006', 'Electro Hogar Don Luis')]
for shop, ph, name in demo: call('tm_register', {'p_shop': shop, 'p_phone': ph, 'p_name': name})
code = adm('tm_admin_new_code', {'p_days': 365, 'p_kind': 'venta', 'p_note': 'Pagó anual por Nequi'})['code']
assert call('tm_activate', {'p_shop': 'demo0001', 'p_code': code})['ok']
adm('tm_admin_gift', {'p_shop': 'demo0003', 'p_days': 30, 'p_note': 'Ganó el concurso de diciembre'})
adm('tm_admin_lifetime', {'p_shop': 'demo0004', 'p_on': True, 'p_note': 'Trabaja conmigo'})
sql("update app.licenses set trial_started_at = now() - interval '20 days' where shop_id = 'demo0005'")
sql("update app.licenses set trial_started_at = now() - interval '9 days' where shop_id in ('demo0002', 'demo0006')")
call('tm_create_team', {'p_shop': 'demo0001', 'p_members': [{'id': 'jefe0001', 'name': 'Jefe', 'role': 'admin', 'pin': '1234'}, {'id': 'tecn0001', 'name': 'Ana', 'role': 'tecnico', 'pin': '4321'}]})

calls = []
def api(route):
    req = route.request; path = req.url.split('.supabase.co')[1]
    if path.startswith('/auth/v1/token'):
        b = json.loads(req.post_data or '{}')
        if b.get('email') == EMAIL and b.get('password') == PASS or b.get('refresh_token') == 'r-' + OWNER:
            return route.fulfill(json={'access_token': 't-' + OWNER, 'refresh_token': 'r-' + OWNER, 'expires_in': 3600})
        return route.fulfill(status=400, json={'error_description': 'Invalid login credentials'})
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
    pg.fill('#email', EMAIL); pg.fill('#pass', 'mala'); pg.click('text=Entrar')
    pg.wait_for_selector('text=Correo o contraseña incorrectos.')
    pg.fill('#pass', PASS); pg.screenshot(path=OUT / '1-entrar.png'); pg.click('text=Entrar')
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
    b.close()
assert not errors, errors
print('PANEL NAVEGADOR OK')
