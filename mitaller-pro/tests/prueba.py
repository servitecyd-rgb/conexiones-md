# Prueba gratis de 15 días y activación, en teléfonos simulados contra la base local.
# Antes: ./server/local_reset.sh      Capturas en /tmp/prueba
import asyncio, json, mimetypes, pathlib, sys, time, psycopg
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); from mockapi import call, DSN
from playwright.async_api import async_playwright
APP = pathlib.Path(__file__).resolve().parent.parent / 'app'; URL = 'https://mitaller.conexionesmd.app/index.html'; errs = []
SHOTS = pathlib.Path('/tmp/prueba'); SHOTS.mkdir(exist_ok=True)
DAY = 864e5
def sql(q, *a):
    with psycopg.connect(DSN) as db:
        cur = db.execute(q, a); return cur.fetchall() if cur.description else None
def age(shop, days): sql("update app.licenses set trial_started_at = now() - make_interval(days => %s) where shop_id = %s", days, shop)
new_code = lambda note='': sql('select app.new_activation_code(%s)', note)[0][0]

class Phone:
    def __init__(s, name): s.name = name; s.online = True
    async def start(s, b):
        s.ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='es-CO')
        async def app(route):
            f = APP / (route.request.url.split('conexionesmd.app/')[1].split('#')[0] or 'index.html')
            await route.fulfill(body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
        async def api(route):
            r = route.request; cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}
            if not s.online: return await route.abort()
            if r.method == 'OPTIONS': return await route.fulfill(status=204, headers=cors)
            try: out = call(r.url.split('/rpc/')[1], r.post_data_json); await route.fulfill(status=200, content_type='application/json', headers=cors, body=json.dumps(out))
            except Exception as e: errs.append(f'API {e}'); await route.fulfill(status=500, headers=cors, body='x')
        await s.ctx.route('https://mitaller.conexionesmd.app/**', app)
        await s.ctx.route('https://*.supabase.co/**', api)
        await s.ctx.add_init_script("window.Android={share:()=>true,get:(u,id)=>setTimeout(()=>netReply(id,'{}'),10)}")
        s.pg = await s.ctx.new_page(); s.pg.on('pageerror', lambda e: errs.append(f'{s.name}: {e}')); s.pg.set_default_timeout(8000)
        await s.pg.goto(URL); return s
    async def ev(s, js): return await s.pg.evaluate(js)
    async def go(s, h): await s.pg.goto(URL + '#/' + h); await s.pg.wait_for_timeout(120)
    async def net(s, on): s.online = on; await s.ctx.set_offline(not on)
    async def shot(s, name): await s.pg.wait_for_timeout(150); await s.pg.screenshot(path=SHOTS / f'{name}.png')
    async def login(s, n, pin):
        await s.pg.select_option('#lock [name=user]', label=n); await s.pg.fill('#lock [name=pin]', pin); await s.pg.click('#lock button.primary'); await s.pg.wait_for_selector('#lock', state='hidden')
    async def reopen(s, n='Marta', pin='1111'): await s.pg.goto('about:blank'); await s.pg.goto(URL); await s.login(n, pin)
    async def welcome(s):
        pg = s.pg
        await pg.click('.kind input[value=motos] + span'); await pg.click('#lock button.primary')
        await pg.fill('#lock [name=name]', 'Taller El Rápido'); await pg.fill('#lock [name=phone]', '300 123 4567'); await pg.select_option('#lock [name=money]', 'cop'); await pg.click('#lock button.primary')
        for k, v in [('an', 'Marta'), ('ap', '1111'), ('tn', 'Pedro'), ('tp', '2222')]: await pg.fill(f'#lock [name={k}]', v)
        await pg.click('#lock button.primary'); await s.login('Marta', '1111')
    async def receive(s, model):
        await s.go('recibir'); await s.pg.fill('[name=cname]', 'Cliente Prueba'); await s.pg.fill('#intake [name=model]', model)
        await s.pg.click('#intake button.wide'); await s.pg.wait_for_selector('.ticket')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # ---- 1. Taller nuevo, solo en el teléfono: la prueba arranca al crearlo
        a = await Phone('tel1').start(b); pg = a.pg
        await a.welcome(); await pg.wait_for_timeout(300)
        shop = await a.ev('lic.shop')
        assert sql('select count(*) from app.licenses where shop_id=%s', shop) == [(1,)]      # quedó registrado en el servidor
        assert 'Te quedan 15 días de prueba gratis' in await pg.inner_text('main .alert.trial')
        await a.shot('1-inicio-15-dias')
        await a.go('ajustes'); assert '15 días' in await pg.inner_text('main'); await a.shot('2-ajustes-licencia')
        await a.receive('CB 190')
        await a.go('ordenes'); assert '.alert' not in await pg.inner_html('main')                   # en otras pantallas no molesta hasta los últimos días
        print('1 la prueba arranca al crear el taller y se registra en el servidor')

        # ---- 2. Sin internet, adelantar el reloj vence; atrasarlo no la revive
        await a.net(False)
        await pg.clock.set_system_time(time.time() + 13 * 86400); await a.reopen()
        assert 'Te quedan 2 días' in await pg.inner_text('main .alert.soon'); await a.go('ordenes'); assert await pg.locator('main .alert.soon').count()
        await a.shot('3-ultimos-dias')
        await pg.clock.set_system_time(time.time() + 16 * 86400); await a.reopen()
        assert 'Terminó la prueba gratis' in await pg.inner_text('main .alert.vencida'); await a.shot('4-vencida-inicio')
        await pg.clock.set_system_time(time.time()); await a.reopen()
        assert await pg.locator('main .alert.vencida').count(), 'atrasar el reloj revivió la prueba'
        print('2 sin internet: el reloj adelantado vence, y atrasarlo no la revive')

        # ---- 3. Vencida: ver y exportar sí; crear y editar no
        await a.go('recibir'); assert 'no se puede recibir' in await pg.inner_text('main'); await a.shot('5-vencida-recibir')
        await a.go('ordenes'); await pg.click('.row >> text=CB 190'); await pg.wait_for_selector('.ticket')       # ver sí
        await pg.click('[data-act=price]'); await pg.wait_for_selector('dialog[open] [name=code]')                 # editar: pide activar
        assert 'Activar la app' in await pg.inner_text('dialog h2'); await a.shot('6-vencida-pide-codigo')
        await pg.click('dialog [data-close]')
        await pg.click('[data-act=receipt]'); await pg.wait_for_selector('dialog img.receipt'); await pg.click('dialog [data-close]')  # recibo sí
        await a.go('ajustes'); await pg.click('[data-act=backup]'); await pg.wait_for_timeout(300)
        assert await a.ev('S.cfg.lastBackup') > 0                                                                  # respaldo sí
        await a.go('dinero'); await pg.click('[data-act=move][data-id=capital]'); assert await pg.locator('dialog[open] [name=code]').count()
        await pg.click('dialog [data-close]')
        try: await a.ev("save('orders', {...S.orders[0], priceCents: 1})"); raise SystemExit('guardó con la prueba vencida')
        except Exception as e: assert 'prueba gratis' in str(e), e
        assert await a.ev('S.orders[0].priceCents') in (0, None)
        print('3 vencida: se ve, se comparte el recibo y se respalda, pero no se edita')

        # ---- 4. Con internet manda el servidor: corrige un reloj adelantado y vence aunque el teléfono diga otra cosa
        await a.net(True); await a.ev('checkLicense()'); await pg.wait_for_timeout(300)
        assert await a.ev('licState().state') == 'prueba', 'el servidor no corrigió el reloj adelantado'
        age(shop, 15); await a.ev('checkLicense()'); await pg.wait_for_timeout(300)
        assert await a.ev('licState().state') == 'vencida'
        print('4 con internet vale la fecha del servidor')

        # ---- 5. Activar con código
        await a.go('inicio'); await pg.click('main .alert.vencida'); await pg.fill('dialog [name=code]', 'MT-AAAA')
        await pg.click('dialog footer .btn'); assert '12 letras' in await pg.inner_text('dialog .err')
        await pg.fill('dialog [name=code]', 'MT-AAAA-BBBB-CCCC'); await pg.click('dialog footer .btn'); await pg.wait_for_selector('dialog .err >> text=no existe')
        await a.shot('7-codigo-malo')
        code = new_code('Taller El Rápido')
        await pg.fill('dialog [name=code]', code.lower()); await pg.click('dialog footer .btn'); await pg.wait_for_selector('dialog[open]', state='hidden')
        assert await a.ev('licState().state') == 'activa' and not await pg.locator('main .alert').count()
        assert sql('select used_by from app.activation_codes') == [(shop,)]
        await a.shot('8-activada-inicio')
        await a.go('ajustes'); assert 'Activada' in await pg.inner_text('main'); await a.shot('9-activada-ajustes')
        await a.receive('XR 150')
        await pg.clock.set_system_time(time.time() + 400 * 86400); await a.reopen(); assert await a.ev('licState().state') == 'activa'
        print('5 código malo se rechaza; el bueno activa para siempre')

        # ---- 6. Taller en la nube: vencido, lo anotado sin internet espera y sube al activar
        c = await Phone('tel2').start(b); await c.welcome(); shop2 = await c.ev('lic.shop')
        await c.go('ajustes'); await c.pg.click('[data-act=connect]'); await c.pg.fill('dialog [name=code]', 'prueba-1234'); await c.pg.click('dialog footer .btn'); await c.pg.wait_for_selector('dialog[open]', state='hidden')
        await c.ev('syncNow()'); await c.ev('syncNow()')
        assert sql('select shop_id from app.team') == [(shop2,)]
        await c.net(False); await c.receive('NKD 125')
        age(shop2, 16); await c.net(True); await c.ev('syncNow()'); await c.ev('syncNow()'); await c.go('inicio')
        assert await c.ev('licState().state') == 'vencida' and await c.ev("DB.all('outbox').then(x=>x.length)") > 0
        assert 'Sin activar' in await c.pg.inner_text('#net'); assert await c.ev("S.orders.length") == 1
        assert sql("select count(*) from app.records where store='orders'") == [(0,)]
        await c.shot('10-nube-vencida-esperando')
        await c.pg.click('main .alert.vencida'); await c.pg.fill('dialog [name=code]', new_code('nube')); await c.pg.click('dialog footer .btn'); await c.pg.wait_for_selector('dialog[open]', state='hidden')
        await c.pg.wait_for_timeout(500); await c.ev('syncNow()'); await c.ev('syncNow()')
        assert await c.ev("DB.all('outbox').then(x=>x.length)") == 0 and sql("select count(*) from app.records where store='orders'") == [(1,)]
        await c.pg.wait_for_selector('#net.ok')
        print('6 en la nube: vencida no se pierde nada; al activar sube lo pendiente')

        print('errores:', errs); assert not errs; print('PRUEBA GRATIS OK'); await b.close()
asyncio.run(main())
