# Panel: pestaña Pagos (comprobantes, aprobar, rechazar), datos de pago y eliminar taller. Antes: ./server/local_reset.sh
# Capturas en /tmp/panel (talleres inventados)
import sys, json, uuid, pathlib, base64, io, psycopg
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE)); from mockapi import call, DSN
OUT = pathlib.Path('/tmp/panel'); OUT.mkdir(exist_ok=True)
PAGE = (HERE.parent / 'admin' / 'index.html').read_text()
OWNER = str(uuid.uuid4())
def sql(q, *a):
    with psycopg.connect(DSN) as db:
        cur = db.execute(q, a); return cur.fetchall() if cur.description else None
sql('insert into app.owners (user_id) values (%s)', OWNER)
adm = lambda fn, body=None: call(fn, body or {}, OWNER)
im = Image.new('RGB', (600, 900), 'white'); d = ImageDraw.Draw(im)
d.text((40, 60), 'COMPROBANTE DE PRUEBA', fill='black'); d.text((40, 120), 'Valor: 10 USD', fill='black'); d.text((40, 160), 'Ref: TX-1234', fill='black')
buf = io.BytesIO(); im.save(buf, 'JPEG', quality=70); FOTO = 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
for shop, ph, name in [('pp000001', '573005550001', 'Celulares La Esquina'), ('pp000002', '573005550002', 'Taller Moto Sur'), ('pp000003', '573005550003', 'PC Rápido')]:
    call('tm_register', {'p_shop': shop, 'p_phone': ph, 'p_name': name, 'p_email': shop + '@ejemplo.com', 'p_pass': 'clave123'})
call('tm_pay_submit', {'p_shop': 'pp000001', 'p_days': 30, 'p_price': '10 US$ al mes', 'p_method': 'Nequi', 'p_reference': 'TX-1234', 'p_proof': FOTO})
call('tm_pay_submit', {'p_shop': 'pp000002', 'p_days': 365, 'p_price': '70 US$ al año', 'p_method': 'Binance', 'p_reference': '', 'p_proof': FOTO})
adm('tm_admin_pay_method_save', {'p_id': None, 'p_name': 'Nequi', 'p_details': '300 000 0000\nA nombre de Mi Taller'})

errors = []
def api(route):
    req = route.request; path = req.url.split('.supabase.co')[1]
    if path.startswith('/auth/v1/'): return route.fulfill(json={'access_token': 't-' + OWNER, 'refresh_token': 'r-' + OWNER, 'expires_in': 3600})
    fn = path.split('/rpc/')[1]; tok = req.headers.get('authorization', '')
    user = tok.split('t-', 1)[1] if tok.startswith('Bearer t-') else None
    route.fulfill(json=call(fn, json.loads(req.post_data or '{}'), user))
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 400, 'height': 860}, device_scale_factor=2)
    pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('dialog', lambda dd: dd.accept('ELIMINAR') if dd.type == 'prompt' else dd.accept())
    pg.route('https://gdbpenudhqzubfhilicl.supabase.co/**', api)
    pg.route('https://panel.mitaller.test/', lambda r: r.fulfill(body=PAGE, content_type='text/html'))
    pg.goto(f'https://panel.mitaller.test/#access_token=t-{OWNER}&refresh_token=r-{OWNER}&expires_in=3600')
    pg.wait_for_selector('.card')
    assert pg.inner_text('#payBadge') == '2' and pg.title().startswith('(2)')
    assert pg.locator('.card:has-text("pago por revisar")').count() == 2
    pg.click('[data-tab=pagos]'); pg.wait_for_selector('[data-pay]'); assert pg.locator('[data-pay]').count() == 2
    pg.screenshot(path=OUT / '9-pagos.png', full_page=True)
    # aprobar el de 1 mes
    pg.click('[data-pay]:has-text("Celulares La Esquina")'); pg.wait_for_selector('#proofImg')
    pg.wait_for_function("document.querySelector('#proofImg').naturalWidth > 0")
    pg.screenshot(path=OUT / '10-comprobante.png', full_page=True)
    pg.click('#ok'); pg.wait_for_function("document.querySelector('#payBadge').textContent === '1'")
    l = call('tm_license', {'p_shop': 'pp000001'})['license']; assert l['status'] == 'activa', l
    # rechazar sin motivo no deja; con motivo sí
    pg.click('[data-pay]:has-text("Taller Moto Sur")'); pg.wait_for_selector('#no'); pg.click('#no')
    assert pg.locator('#dlg[open]').count() == 1
    pg.fill('#why', 'No llegó el pago a Binance'); pg.click('#no'); pg.wait_for_function("document.querySelector('#payBadge').hidden")
    assert not pg.title().startswith('(')
    st = call('tm_pay_status', {'p_shop': 'pp000002'})['payment']; assert st['status'] == 'rechazado' and st['note'] == 'No llegó el pago a Binance', st
    pg.click('#seeDone'); pg.wait_for_selector('.list .card:has-text("Rechazado")'); assert pg.locator('.list .card:has-text("Aprobado")').count() == 1
    # datos de pago: agregar, editar, ocultar, borrar
    pg.fill('#mname', 'Bancolombia'); pg.fill('#mdet', 'Ahorros 123-456789-00\nTitular: Mi Taller'); pg.click('#msave'); pg.wait_for_selector('.method:has-text("Bancolombia")')
    assert [m['name'] for m in call('tm_pay_info', {})['methods']] == ['Nequi', 'Bancolombia']
    pg.click('.method:has-text("Bancolombia") [data-edit]'); pg.uncheck('#mon'); pg.click('#msave'); pg.wait_for_selector('.method.off:has-text("Bancolombia")')
    assert [m['name'] for m in call('tm_pay_info', {})['methods']] == ['Nequi']
    pg.screenshot(path=OUT / '11-datos-de-pago.png', full_page=True)
    pg.click('.method:has-text("Bancolombia") [data-delm]'); pg.wait_for_selector('.method:has-text("Bancolombia")', state='detached')
    # notificación cuando llega un pago nuevo (con permiso)
    pg.evaluate("() => { window.__n = []; window.Notification = class { constructor(t, o) { __n.push(t + ': ' + o.body); } static get permission() { return 'granted'; } }; }")
    call('tm_pay_submit', {'p_shop': 'pp000003', 'p_days': 30, 'p_price': '10 US$ al mes', 'p_method': 'Nequi', 'p_reference': '', 'p_proof': FOTO})
    pg.evaluate("() => load()"); pg.wait_for_function("window.__n.length === 1"); assert pg.inner_text('#payBadge') == '1'
    # eliminar un taller desde el panel
    pg.click('[data-tab=talleres]'); pg.click('.card:has-text("PC Rápido")'); pg.wait_for_selector('[data-delete]')
    pg.click('[data-delete]'); pg.wait_for_selector('.card:has-text("PC Rápido")', state='detached'); pg.wait_for_function("document.querySelector('#payBadge').hidden")
    assert sql("select count(*) from app.licenses where shop_id = 'pp000003'")[0][0] == 0
    b.close()
assert not errors, errors
print('PANEL PAGOS OK')
