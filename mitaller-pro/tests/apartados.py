# Usuarios "Administrador / Trabajador 1, 2…" y apartados del dinero editables (nombre y %)
import asyncio, pathlib
from playwright.async_api import async_playwright
import sys as _s; _s.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fakeserver import fake_cloud
import mimetypes
A = pathlib.Path(__file__).resolve().parent.parent / 'app'; URL = 'https://mitaller.conexionesmd.app/index.html'
async def welcome_pass(pg, kind='celulares', money='cop'):
    await pg.wait_for_selector('#lock .kinds'); await pg.click(f'.kind input[value={kind}] + span'); await pg.click('#lock button.primary')
    await pg.fill('#lock [name=name]', 'Taller Prueba'); await pg.fill('#lock [name=phone]', '300 555 0101'); await pg.fill('#lock [name=email]', 'dueno@ejemplo.com'); await pg.fill('#lock [name=pass]', 'clave123'); await pg.select_option('#lock [name=money]', money); await pg.click('#lock button.primary')
    await pg.wait_for_selector('#lock [name=an]')
OUT = pathlib.Path('/tmp/apartados'); OUT.mkdir(exist_ok=True)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='es-CO')
        async def app(route):
            f = A / (route.request.url.split('conexionesmd.app/')[1].split('#')[0] or 'index.html')
            await route.fulfill(body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
        await ctx.route('https://mitaller.conexionesmd.app/**', app)
        await fake_cloud(ctx)
        await ctx.add_init_script("window.Android={share:()=>true}")
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.set_default_timeout(8000)
        shot = lambda n, full=False: pg.screenshot(path=str(OUT / f'{n}.png'), full_page=full)
        await pg.goto(URL); await welcome_pass(pg, money='cop')
        body = await pg.inner_text('#lock')
        assert 'esposa' not in body.lower() and 'hermano' not in body.lower() and 'Trabajador 1' in body
        await pg.click('[data-addworker]'); await pg.click('[data-addworker]')
        assert 'Trabajador 3' in await pg.inner_text('#lock')
        for k, v in [('an', 'Carla'), ('ap', '1111'), ('wn0', 'José'), ('wp0', '2222'), ('wc0', '40'), ('wn1', 'Andrés'), ('wp1', '3333'), ('wc1', '60')]:
            await pg.fill(f'#lock [name={k}]', v)
        await shot('1-usuarios', True)
        await pg.click('#lock button.primary')
        await pg.select_option('#lock [name=user]', label='Carla'); await pg.fill('#lock [name=pin]', '1111'); await pg.click('#lock button.primary'); await pg.wait_for_selector('#lock', state='hidden')
        w = await pg.evaluate("Object.fromEntries(S.users.map(u => [u.name, [u.role, techPct(u)]]))")
        assert w == {'Carla': ['admin', 33.33], 'José': ['tecnico', 40], 'Andrés': ['tecnico', 60]}, w  # el tercer trabajador vacío no se crea
        # una orden entregada con el reparto de antes (mitad gastos, mitad capital)
        await pg.evaluate("""async () => { const now = Date.now(), t = n => S.users.find(u => u.name === n).id;
          await DB.put('clients', { id: 'c1', name: 'Cliente', createdAt: now });
          const o = { id: 'o1', number: 1, createdAt: now, clientId: 'c1', techId: t('José'), device: { brand: 'Moto', model: 'G' }, status: 'entregado', work: '', priceCents: 10000000, parts: [], extras: [], payments: [{ id: 'p', at: now, method: 'Efectivo', currency: 'COP', amount: 10000000, usdCents: 10000000 }], photos: [], deliveredAt: now };
          freeze(o); await DB.put('orders', o); S.orders = await DB.all('orders'); S.clients = await DB.all('clients'); }""")
        # Ajustes > Reparto del dinero: renombrar, agregar dos, quitar gastos
        await pg.goto(URL + '#/ajustes'); await pg.click('[data-act=funds]')
        await pg.fill('dialog [name=payName]', 'Comisiones')
        await pg.fill('dialog [name=name1]', 'Tienda'); await pg.fill('dialog [name=pct1]', '60')
        await pg.click('[data-addfund]'); await pg.fill('dialog [name=name2]', 'Ahorro'); await pg.fill('dialog [name=pct2]', '30')
        assert await pg.input_value('dialog [name=name1]') == 'Tienda'  # agregar no borra lo escrito
        await pg.click('[data-addfund]'); await pg.fill('dialog [name=name3]', 'Socio'); await pg.fill('dialog [name=pct3]', '20')
        await pg.check('dialog [name=del0]')
        await pg.wait_for_selector('[data-sum] .bad'); await shot('2-apartados-mal')
        await pg.click('dialog footer .btn'); assert 'Deben sumar 100%' in await pg.inner_text('dialog .err')
        await pg.fill('dialog [name=pct3]', '10'); await pg.wait_for_selector('[data-sum] .good'); await shot('3-apartados')
        await pg.click('dialog footer .btn'); await pg.wait_for_selector('dialog[open]', state='hidden')
        cfg = await pg.evaluate("S.cfg.funds.map(f => [f.name, f.pct, !!f.off])")
        assert cfg == [['Tienda', 60, False], ['Ahorro', 30, False], ['Socio', 10, False], ['Gastos varios', 50, True]], cfg
        assert 'Tienda 60%, Ahorro 30%, Socio 10%' in await pg.inner_text('main')
        await shot('4-ajustes')
        # una orden nueva de Andrés (60%): 100.000 de ganancia → 60.000 / resto 40.000 en 60/30/10
        await pg.evaluate("""async () => { const now = Date.now(), o = { ...S.orders[0], id: 'o2', number: 2, techId: S.users.find(u => u.name === 'Andrés').id };
          freeze(o); await DB.put('orders', o); S.orders = await DB.all('orders'); }""")
        d = await pg.evaluate("settleOf(S.orders.find(o => o.id === 'o2')).dist")
        assert d['sueldo'] == 6000000 and d['capital'] == 2400000 and sorted(d.values()) == [400000, 1200000, 2400000, 6000000], d
        d1 = await pg.evaluate("settleOf(S.orders.find(o => o.id === 'o1')).dist")
        assert d1 == {'sueldo': 4000000, 'gastos': 3000000, 'capital': 3000000}, d1  # lo entregado antes no cambia
        await pg.goto(URL + '#/dinero'); await pg.wait_for_selector('.funds')
        cards = await pg.eval_on_selector_all('.fund span', 'x => x.map(e => e.textContent)')
        assert cards == ['Comisiones', 'Tienda', 'Ahorro', 'Socio', 'Gastos varios', 'Reposición de inversión'], cards  # gastos apagado pero con dinero
        await shot('5-dinero', True)
        # traspasar lo de gastos a Ahorro y ya no aparece
        await pg.click('[data-act=move][data-id=gastos]'); await pg.select_option('[name=type]', 'traspaso')
        opts = await pg.eval_on_selector_all('dialog [name=to] option', 'x => x.map(e => e.textContent)')
        assert opts == ['Tienda', 'Ahorro', 'Socio', 'Reposición de inversión'], opts
        await pg.select_option('dialog [name=to]', label='Ahorro'); await pg.fill('dialog [name=amount]', '30.000'); await pg.click('dialog footer .btn'); await pg.wait_for_selector('dialog[open]', state='hidden')
        cards = await pg.eval_on_selector_all('.fund span', 'x => x.map(e => e.textContent)')
        assert 'Gastos varios' not in cards, cards
        await pg.goto(URL + '#/inicio'); await pg.wait_for_selector('.split'); await shot('6-inicio')
        dts = await pg.eval_on_selector_all('.hero .split dt', 'x => x.map(e => e.textContent)')
        assert dts == ['Reposición de inversión', 'Comisiones', 'Tienda', 'Ahorro', 'Socio', 'Gastos varios'], dts
        # editar trabajador: un solo campo de %
        await pg.goto(URL + '#/ajustes'); await pg.click('[data-act=edituser] >> text=José')
        assert await pg.input_value('dialog [name=pct]') == '40'
        await pg.fill('dialog [name=pct]', '45,5'); await shot('7-trabajador'); await pg.click('dialog footer .btn'); await pg.wait_for_selector('dialog[open]', state='hidden')
        assert await pg.evaluate("techPct(S.users.find(u => u.name === 'José'))") == 45.5
        assert 'Gana 45,5%' in await pg.inner_text('main')
        assert not errs, errs
        print('APARTADOS OK'); await b.close()

asyncio.run(main())
