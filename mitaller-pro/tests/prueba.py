# Prueba gratis, registro con WhatsApp y licencia mensual/anual, en teléfonos simulados contra la base local.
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
def shift(shop, days): sql("update app.licenses set trial_started_at = trial_started_at - make_interval(days => %s), paid_until = paid_until - make_interval(days => %s) where shop_id = %s", days, days, shop)
new_code = lambda days=30, note='': sql('select app.new_activation_code(%s, %s)', days, note)[0][0]
near = lambda a, b: abs(a - b) < 120e3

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
    async def shot(s, name, full=False): await s.pg.wait_for_timeout(200); await s.pg.screenshot(path=SHOTS / f'{name}.png', full_page=full, style='#toast{display:none}')
    async def login(s, n, pin):
        await s.pg.select_option('#lock [name=user]', label=n); await s.pg.fill('#lock [name=pin]', pin); await s.pg.click('#lock button.primary'); await s.pg.wait_for_selector('#lock', state='hidden')
    async def reopen(s, n='Marta', pin='1111'): await s.pg.goto('about:blank'); await s.pg.goto(URL); await s.login(n, pin)
    async def biz(s, phone, name='Taller El Rápido'):
        pg = s.pg
        await pg.click('.kind input[value=motos] + span'); await pg.click('#lock button.primary')
        await pg.fill('#lock [name=name]', name); await pg.fill('#lock [name=phone]', phone); await pg.fill('#lock [name=email]', f'{s.name}@ejemplo.com'); await pg.fill('#lock [name=pass]', 'clave123'); await pg.select_option('#lock [name=money]', 'cop')
        await pg.click('#lock button.primary')
    async def users(s):
        pg = s.pg; await pg.wait_for_selector('#lock [name=an]')
        for k, v in [('an', 'Marta'), ('ap', '1111'), ('wn0', 'Pedro'), ('wp0', '2222')]: await pg.fill(f'#lock [name={k}]', v)
        await pg.click('#lock button.primary'); await s.login('Marta', '1111')
    async def receive(s, model):
        await s.go('recibir'); await s.pg.fill('[name=cname]', 'Cliente Prueba'); await s.pg.fill('#intake [name=model]', model)
        await s.pg.click('#intake button.wide'); await s.pg.wait_for_selector('.ticket')
    async def code(s, c):
        await s.pg.fill('dialog [name=code]', c); await s.pg.click('dialog footer .btn')
    async def lic(s): return await s.ev('licState()')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # ---- (b) crear el taller exige internet una vez; (a) queda registrado con su WhatsApp
        a = await Phone('tel1').start(b); pg = a.pg
        await a.net(False); await a.biz('300 123 4567')
        await pg.wait_for_selector('#lock .err >> text=No hay internet'); await a.shot('b-sin-internet')
        assert not await a.ev('S.cfg.setupDone')
        await a.net(True); await pg.click('#lock button.primary'); await a.users()
        shop = await a.ev('lic.shop')
        assert sql('select phone, name, trial from app.licenses where shop_id=%s', shop) == [('573001234567', 'Taller El Rápido', True)]
        assert 'Te quedan 15 días de prueba gratis' in await pg.inner_text('main .alert.trial')
        await a.shot('1-prueba-inicio')
        await pg.click('main .alert.trial'); await pg.wait_for_selector('dialog[open] .plans')
        assert '10 US$ al mes' in await pg.inner_text('dialog') and '70 US$ al año' in await pg.inner_text('dialog')
        href = await pg.get_attribute('dialog .plan >> nth=1', 'href'); assert 'wa.me/573242740776' in href and 'anual' in href and shop in href
        await a.shot('1b-prueba-activar'); await pg.click('dialog [data-close]')
        await a.receive('CB 190')
        print('a/b crear el taller pide internet una vez y lo registra con su WhatsApp')

        # ---- (a) el mismo WhatsApp en otro teléfono no tiene otra prueba
        d = await Phone('tel-dup').start(b); await d.biz('+57 300 123 4567', 'Otro Taller'); await d.users()
        assert (await d.lic())['state'] == 'vencida'
        assert 'ya usó su prueba gratis' in await d.pg.inner_text('main .alert.vencida'); await d.shot('a-whatsapp-repetido')
        await d.ctx.close()
        print('a un mismo WhatsApp no abre otra prueba')

        # ---- reloj manipulado sin internet: adelantarlo vence, atrasarlo no revive
        await a.net(False)
        await pg.clock.set_system_time(time.time() + 13 * 86400); await a.reopen()
        assert 'Te quedan 2 días' in await pg.inner_text('main .alert.soon')
        await pg.clock.set_system_time(time.time() + 16 * 86400); await a.reopen()
        assert 'Terminó la prueba gratis' in await pg.inner_text('main .alert.vencida')
        await pg.clock.set_system_time(time.time()); await a.reopen()
        assert await pg.locator('main .alert.vencida').count(), 'atrasar el reloj revivió la prueba'
        print('reloj: sin internet, adelantarlo vence y atrasarlo no la revive')

        # ---- vencida: ver y exportar sí; crear y editar no
        await a.shot('2-vencida-inicio')
        await a.go('recibir'); assert 'No se puede recibir' in await pg.inner_text('main'); await a.shot('2b-vencida-recibir')
        await a.go('ordenes'); await pg.click('.row >> text=CB 190'); await pg.wait_for_selector('.ticket')
        await pg.click('[data-act=price]'); await pg.wait_for_selector('dialog[open] [name=code]'); await pg.click('dialog [data-close]')
        await pg.click('[data-act=receipt]'); await pg.wait_for_selector('dialog img.receipt'); await pg.click('dialog [data-close]')
        await a.go('ajustes'); await pg.click('[data-act=backup]'); await pg.wait_for_timeout(300); assert await a.ev('S.cfg.lastBackup') > 0
        try: await a.ev("save('orders', {...S.orders[0], priceCents: 1})"); raise SystemExit('guardó vencida')
        except Exception as e: assert 'prueba gratis' in str(e), e
        print('vencida: se ve, se comparte y se respalda, pero no se edita')

        # ---- con internet manda el servidor
        await a.net(True); await a.ev('checkLicense()'); await pg.wait_for_timeout(300)
        assert (await a.lic())['state'] == 'prueba', 'el servidor no corrigió el reloj adelantado'
        shift(shop, 15); await a.ev('checkLicense()'); await pg.wait_for_timeout(300)
        assert (await a.lic())['state'] == 'vencida'
        print('con internet vale la hora del servidor')

        # ---- (c)(d)(e) activar: código malo, ajeno, bueno mensual, renovar anual, repetido
        await a.go('inicio'); await pg.click('main .alert.vencida')
        await a.code('MT-AAAA'); assert '12 letras' in await pg.inner_text('dialog .err')
        await a.code('MT-AAAA-BBBB-CCCC'); await pg.wait_for_selector('dialog .err >> text=Te quedan 4 intentos')
        await a.shot('3-activar-codigo-malo')
        other = new_code(30); sql("insert into app.licenses (shop_id, phone) values ('ajeno01','570000000000')")
        call('tm_activate', {'p_shop': 'ajeno01', 'p_code': other})
        await a.code(other); await pg.wait_for_selector('dialog .err >> text=ya lo usó otro taller')
        month = new_code(30, 'Taller El Rápido mes')
        await a.code(month.lower()); await pg.wait_for_selector('dialog[open]', state='hidden')
        st = await a.lic(); assert st['state'] == 'activa' and st['days'] == 30, st
        assert not await pg.locator('main .alert.trial, main .alert.vencida').count()
        await a.go('ajustes'); assert 'Activa hasta el' in await pg.inner_text('main')
        await a.shot('4-activa-ajustes')
        await pg.click('[data-act=license]'); await pg.wait_for_selector('dialog[open] [name=code]')
        await a.code(new_code(365, 'Taller El Rápido año')); await pg.wait_for_selector('dialog[open]', state='hidden')
        assert (await a.lic())['days'] == 395
        await pg.click('[data-act=license]'); await a.code(month); await pg.wait_for_selector('dialog .err >> text=ya está aplicado')
        assert (await a.lic())['days'] == 395
        await pg.click('dialog [data-close]'); await pg.click('[data-act=license]'); await pg.wait_for_selector('dialog[open] [name=code]')
        await a.shot('4b-activa-renovar')
        await pg.click('dialog [data-close]')
        await a.receive('XR 150')
        print('d mensual activa 30 días, anual suma 365; e repetido y ajeno no sirven')

        # ---- aviso de renovación los últimos 5 días de lo pagado
        shift(shop, 391); await a.ev('checkLicense()'); await a.go('ordenes')
        assert 'Tu licencia vence en 4 días' in await pg.inner_text('main .alert.soon'); await a.shot('4c-renovar-pronto')
        shift(shop, 5); await a.ev('checkLicense()'); await a.go('inicio')
        assert 'Tu licencia venció' in await pg.inner_text('main .alert.vencida')
        print('lo pagado avisa 5 días antes y también vence')

        # ---- (c) 5 intentos fallidos bloquean
        await pg.click('main .alert.vencida')
        for i in range(5):
            await a.code(f'MT-AAAA-BBBB-CCC{"DEFGH"[i]}'); await pg.wait_for_timeout(250)
        await pg.wait_for_selector('dialog[open] >> text=Se bloquearon los códigos')
        assert not await pg.locator('dialog [name=code]').count()
        await a.shot('c-bloqueado')
        await pg.click('dialog [data-close]')
        sql('select app.unblock_codes(%s)', shop)
        await a.ev('checkLicense()'); await pg.wait_for_timeout(200); await pg.click('main .alert.vencida')
        await a.code(new_code(30)); await pg.wait_for_selector('dialog[open]', state='hidden'); assert (await a.lic())['state'] == 'activa'
        print('c 5 intentos fallidos bloquean; desbloqueado por el dueño, activa')

        # ---- taller en la nube: vencido, lo anotado sin internet espera y sube al activar
        c = await Phone('tel2').start(b); await c.biz('300 765 4321'); await c.users(); shop2 = await c.ev('lic.shop')
        await c.go('ajustes'); await c.pg.click('[data-act=connect]'); await c.pg.click('dialog #create'); await c.pg.wait_for_selector('dialog[open] .box.code'); await c.pg.click('dialog [data-close]')
        await c.ev('syncNow()'); await c.ev('syncNow()')
        assert sql('select shop_id from app.teams') == [(shop2,)]
        await c.net(False); await c.receive('NKD 125')
        shift(shop2, 16); await c.net(True); await c.ev('syncNow()'); await c.ev('syncNow()'); await c.go('inicio')
        assert (await c.lic())['state'] == 'vencida' and await c.ev("DB.all('outbox').then(x=>x.length)") > 0
        assert 'Sin activar' in await c.pg.inner_text('#net') and sql("select count(*) from app.records where store='orders'") == [(0,)]
        await c.pg.click('main .alert.vencida'); await c.code(new_code(30)); await c.pg.wait_for_selector('dialog[open]', state='hidden')
        await c.pg.wait_for_timeout(500); await c.ev('syncNow()'); await c.ev('syncNow()')
        assert await c.ev("DB.all('outbox').then(x=>x.length)") == 0 and sql("select count(*) from app.records where store='orders'") == [(1,)]
        print('en la nube: vencida no se pierde nada; al activar sube lo pendiente')

        # de por vida (lo da el dueño desde el panel): sin avisos, sin plan que comprar, escribe aunque pase el tiempo
        sql("update app.licenses set lifetime = true where shop_id = %s", shop2); shift(shop2, 400)
        await c.ev('syncNow()'); await c.pg.wait_for_timeout(300); await c.go('inicio')
        st = await c.lic(); assert st['state'] == 'activa' and st.get('lifetime'), st
        assert await c.pg.locator('main .alert.trial, main .alert.vencida').count() == 0, await c.pg.locator('main .alert.trial, main .alert.vencida').all_inner_texts()
        await c.receive('Bici de por vida')
        await c.go('ajustes'); await c.pg.wait_for_selector('text=De por vida'); await c.shot('i-ajustes-de-por-vida')
        await c.pg.click('[data-act=license]'); await c.pg.wait_for_selector('dialog[open] >> text=Licencia de por vida.')
        assert await c.pg.locator('dialog[open] .plan').count() == 0; await c.shot('j-licencia-de-por-vida')
        await c.pg.click('dialog [data-close]')
        # al quitarlo vuelve a contar y queda vencida
        sql("update app.licenses set lifetime = false where shop_id = %s", shop2)
        await c.ev('syncNow()'); await c.pg.wait_for_timeout(300)
        assert (await c.lic())['state'] == 'vencida'
        print('de por vida: no vence; al quitarlo vuelve a vencida')

        print('errores:', errs); assert not errs; print('PRUEBA GRATIS OK'); await b.close()
if __name__ == "__main__": asyncio.run(main())
