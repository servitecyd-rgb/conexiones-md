import pathlib
import asyncio, functools, threading, http.server, json, sys
from playwright.async_api import async_playwright
import sys as _s; _s.path.insert(0,str(pathlib.Path(__file__).resolve().parent)); from fakeserver import fake_cloud
APP=str(pathlib.Path(__file__).resolve().parent.parent/'app'); OUT='/tmp/shots'
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8765),functools.partial(Q,directory=APP))
threading.Thread(target=srv.serve_forever,daemon=True).start()
import os; os.makedirs(OUT,exist_ok=True)

async def welcome_pass(pg, kind='celulares', money='usd_bs'):
    await pg.wait_for_selector('#lock .kinds'); await pg.click(f'.kind input[value={kind}] + span'); await pg.click('#lock button.primary')
    await pg.fill('#lock [name=name]','Taller Prueba'); await pg.fill('#lock [name=phone]','300 555 0101'); await pg.fill('#lock [name=email]','dueno@ejemplo.com'); await pg.fill('#lock [name=pass]','clave123'); await pg.select_option('#lock [name=money]',money); await pg.click('#lock button.primary')
    await pg.wait_for_selector('#lock [name=an]')

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,locale='es-VE',accept_downloads=True)
        await fake_cloud(ctx)
        async def api(route):
            v=939.3233 if 'dolares' in route.request.url else 1014.037
            await route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*'},content_type='application/json',body=json.dumps({'promedio':v,'fechaActualizacion':'2026-12-11T00:00:00-04:00'}))
        await ctx.route('https://ve.dolarapi.com/**',api)
        pg=await ctx.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.on('console',lambda m: m.type=='error' and errs.append(m.text))
        url='http://127.0.0.1:8765/index.html'
        await pg.goto(url)
        await welcome_pass(pg)
        await pg.click('[data-addworker]')
        for k,v in [('an','Ana'),('ap','1111'),('wn0','Luis'),('wp0','2222'),('wn1','Pedro'),('wp1','3333')]: await pg.fill(f'#lock [name={k}]',v)
        await pg.click('#lock button.primary')
        async def login(name,pin):
            await pg.select_option('#lock [name=user]',label=name); await pg.fill('#lock [name=pin]',pin); await pg.click('#lock button'); await pg.wait_for_selector('#lock',state='hidden')
        await login('Ana','1111'); await pg.wait_for_selector('text=BCV $ 939,32')
        save=lambda: pg.click('dialog footer .btn')
        closed=lambda: pg.wait_for_selector('dialog[open]',state='hidden')
        async def shot(n,full=False): await pg.screenshot(path=f'{OUT}/{n}.png',full_page=full,style='#toast{display:none}')
        # inventario
        await pg.click('#nav >> text=Inventario'); await pg.click('[data-act=newprod]')
        await pg.fill('[name=name]','Pantalla Samsung A14'); await pg.fill('[name=cost]','15'); await pg.fill('[name=price]','30'); await pg.fill('[name=qty]','3'); await save(); await closed()
        await pg.click('[data-act=newprod]'); await pg.fill('[name=name]','Cargador tipo C'); await pg.select_option('[name=category]','Accesorio'); await pg.fill('[name=cost]','3'); await pg.fill('[name=price]','6'); await pg.fill('[name=qty]','10'); await save(); await closed()
        # recepción
        await pg.click('#nav >> text=Recibir')
        await pg.fill('[name=cname]','María Pérez'); await pg.fill('[name=cphone]','0412-1234567'); await pg.fill('[name=brand]','Samsung'); await pg.fill('[name=model]','A14')
        await pg.click('text=Pantalla rota'); await pg.fill('[name=fault]','Se cayó y no da imagen'); await pg.fill('[name=estimate]','45'); await pg.fill('[name=deposit]','10')
        await shot('2-recibir'); await pg.click('#intake button.wide'); await pg.wait_for_selector('.ticket')
        orden=pg.url
        await pg.click('[data-act=work]'); await pg.click('text=Cambio de pantalla'); await save(); await closed()
        await pg.click('[data-act=part]'); await pg.select_option('dialog [name=pid]', label='Pantalla Samsung A14 (quedan 3)'); await save(); await closed()
        await pg.click('[data-act=price]'); await pg.fill('[name=price]','45'); await shot('3-precio'); await save(); await closed()
        await shot('4-orden',True)
        await pg.click('[data-act=deliver]'); await pg.select_option('dialog [name=method]','Pago móvil')
        assert (await pg.input_value('dialog [name=amount]'))=='32876.32', await pg.input_value('dialog [name=amount]')
        await save(); await closed()
        assert await pg.locator('text=Falta').count()
        await pg.click('#nav >> text=Inicio'); await pg.wait_for_selector('.hero'); await shot('1-inicio',True)
        async def funds():
            return await pg.evaluate("Calc.funds(S.orders,S.sales,S.movements,S.cfg.weights)")
        f=await funds(); assert (f['sueldo'],f['gastos'],f['capital'],f['reposicion'],f['abonos'])==(1500,750,750,1500,0), f
        # venta
        await pg.click('text=Vender accesorio'); await pg.click('[data-act=addcart] >> text=Cargador'); await pg.fill('dialog [name=qty]','2'); await save(); await closed()
        await pg.click('[data-act=checkout]'); await save(); await closed()
        f=await funds(); assert (f['sueldo'],f['reposicion'])==(1500,2100), f
        # retiro y traspaso
        await pg.click('#nav >> text=Dinero'); await pg.click('[data-act=paytech] >> nth=0'); await pg.fill('[name=amount]','100'); await save()
        assert 'Escribe un monto' in await pg.inner_text('dialog .err')
        await pg.fill('[name=amount]','5'); await save(); await closed()
        await pg.click('[data-act=move][data-id=gastos]'); await pg.select_option('[name=type]','traspaso'); await pg.fill('[name=amount]','2'); await save(); await closed()
        f=await funds(); assert (f['sueldo'],f['gastos'],f['capital']) == (1000,850,1250), f
        await shot('5-dinero',True)
        await pg.click('[data-act=delmove] >> nth=0'); await save(); await closed()
        # entrada de mercancía y borrar registro
        await pg.click('#nav >> text=Inventario'); await pg.click('#list >> text=Cargador'); await pg.click('[data-act=buy]'); await pg.fill('[name=qty]','5'); await save(); await closed()
        await pg.click('[data-act=delentry] >> nth=0'); await save(); await closed()
        await pg.click('[data-act=adjust]'); await pg.fill('[name=real]','7'); await save(); await closed()
        await pg.click('[data-act=editprod]'); await save(); await closed()
        # orden: whatsapp, recibo, foto, extra, garantía
        await pg.goto(orden); await pg.wait_for_selector('.ticket')
        await pg.click('[data-act=wa]'); href=await pg.get_attribute('#go','href'); assert 'wa.me/584121234567' in href; await pg.click('dialog [data-close]')
        await pg.click('[data-act=receipt]'); await pg.wait_for_selector('img.receipt'); await shot('6-recibo'); await pg.click('dialog [data-close]')
        from PIL import Image; Image.new('RGB',(1600,1200),'#345').save('/tmp/foto.jpg')
        await pg.set_input_files('[data-photo]','/tmp/foto.jpg'); await pg.wait_for_selector('.photos img')
        await pg.click('[data-act=regarantia]'); await save(); await pg.wait_for_selector('text=Garantía de la orden')
        await pg.click('[data-act=extra]'); await pg.fill('[name=concept]','Flex'); await pg.fill('[name=cost]','4'); await save(); await closed()
        await pg.select_option('[data-status]','entregado'); await save(); await closed()
        f=await funds(); assert f['reposicion']==2500 and f['capital']==650 and f['gastos']==1050 and f['sueldo']==1000, f
        # devuelto con abono
        await pg.click('#nav >> text=Recibir'); await pg.fill('[name=cname]','José Ruiz'); await pg.fill('[name=model]','iPhone 11'); await pg.click('#intake button.wide'); await pg.wait_for_selector('.ticket')
        await pg.click('[data-act=pay]'); await pg.fill('dialog [name=amount]','5'); await save(); await closed()
        await pg.select_option('[data-status]','devuelto'); await save(); await closed()
        assert await pg.locator('text=Tienes que devolverle').count()
        await pg.click('[data-act=delpay]'); await save(); await closed()
        await pg.click('[data-act=delorder]'); await save(); await closed()
        for h in ['ordenes/todos','clientes','reportes','ajustes','dinero','inventario']:
            await pg.goto(url+'#/'+h); await pg.wait_for_timeout(150)
            w=await pg.evaluate('document.documentElement.scrollWidth'); assert w<=390,(h,w)
            await shot('v-'+h.replace('/','-'))
        await pg.goto(url+'#/reportes')
        async with pg.expect_download() as d: await pg.click('[data-act=csv]')
        csv=open(await (await d.value).path(),encoding='utf-8-sig').read(); assert 'María Pérez' in csv
        await pg.goto(url+'#/ajustes')
        async with pg.expect_download() as d: await pg.click('[data-act=backup]')
        backup=await (await d.value).path(); import shutil; shutil.copy(backup,'/tmp/backup.json')
        await pg.click('[data-act=newuser]'); await pg.fill('[name=name]','Luis'); await save(); assert 'Ya hay' in await pg.inner_text('dialog .err'); await pg.click('dialog [data-close]')
        await pg.click('[data-act=theme]'); await pg.wait_for_selector('text=Usar tema oscuro'); await pg.goto(url+'#/inicio'); await shot('7-claro'); await pg.goto(url+'#/ajustes'); await pg.click('[data-act=theme]'); await pg.wait_for_selector('text=Usar tema claro')
        before=await funds()
        await pg.set_input_files('[data-restore]','/tmp/backup.json'); await save(); await login('Ana','1111')
        assert await funds()==before
        await pg.goto(url+'#/actividad'); await pg.wait_for_selector('text=BORRÓ la orden')
        await pg.goto(url+'#/ajustes'); await pg.click('[data-act=pin]'); await pg.fill('[name=pin]','1234'); await pg.fill('[name=again]','1234'); await save(); await closed()
        await pg.evaluate('navigator.serviceWorker.ready'); await pg.reload(); await pg.wait_for_selector('#lock:not([hidden])')
        await ctx.set_offline(True); await pg.reload(); await pg.wait_for_selector('#lock [name=user]')
        await login('Ana','1234'); await pg.wait_for_selector('.hero')
        assert await funds()==before
        print('errores de consola:',errs); print('TODO OK')
        await b.close()
asyncio.run(main()); srv.shutdown()
