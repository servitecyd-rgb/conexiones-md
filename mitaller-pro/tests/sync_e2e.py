# Tres teléfonos simulados contra la base local: actualizar, conectar, sincronizar, sin internet, permisos
import asyncio, json, mimetypes, pathlib, sys
sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent)); from mockapi import call
from playwright.async_api import async_playwright
NEW=pathlib.Path(str(pathlib.Path(__file__).resolve().parent.parent/'app')); OLD=NEW
URL='https://mitaller.conexionesmd.app/index.html'; errs=[]; CODE=['']

class Phone:
    def __init__(s,name,assets=NEW): s.name=name; s.assets=assets; s.online=True
    async def start(s,b):
        s.ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,locale='es-VE')
        async def app(route):
            f=s.assets/(route.request.url.split('conexionesmd.app/')[1].split('#')[0] or 'index.html')
            await route.fulfill(body=f.read_bytes(),content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
        async def api(route):
            r=route.request
            if not s.online: return await route.abort()
            if r.method=='OPTIONS': return await route.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'})
            try: out=call(r.url.split('/rpc/')[1], r.post_data_json); await route.fulfill(status=200,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(out))
            except Exception as e: errs.append(f'API {e}'); await route.fulfill(status=500,headers={'Access-Control-Allow-Origin':'*'},body='x')
        await s.ctx.route('https://mitaller.conexionesmd.app/**',app)
        await s.ctx.route('https://*.supabase.co/**',api)
        await s.ctx.add_init_script("""window.Android={share:()=>true,get:(u,id)=>setTimeout(()=>netReply(id,JSON.stringify({promedio:939.32,fechaActualizacion:'2026-12-11'})),10)}""")
        s.pg=await s.ctx.new_page(); s.pg.on('pageerror',lambda e:errs.append(f'{s.name}: {e}'))
        s.pg.set_default_timeout(8000)
        await s.pg.goto(URL)
        return s
    async def save(s): await s.pg.click('dialog footer .btn')
    async def closed(s): await s.pg.wait_for_selector('dialog[open]',state='hidden')
    async def ok(s): await s.save(); await s.closed()
    async def go(s,h): await s.pg.goto(URL+'#/'+h); await s.pg.wait_for_timeout(80)
    async def ev(s,js): return await s.pg.evaluate(js)
    async def sync(s): await s.ev("document.activeElement.blur()"); await s.ev("syncNow()"); await s.ev("syncNow()")
    async def login(s,n,pin):
        await s.pg.select_option('#lock [name=user]',label=n); await s.pg.fill('#lock [name=pin]',pin); await s.pg.click('#lock button.primary'); await s.pg.wait_for_selector('#lock',state='hidden')
    async def connect(s,code=None): await s.pg.fill('dialog [name=code]',code or CODE[0]); await s.save()
    async def net(s,on): s.online=on; await s.ctx.set_offline(not on)
    async def order(s,num): return await s.ev(f"S.orders.find(o=>orderNo(o)=='{num}')")

async def welcome_pass(pg, kind='celulares', money='usd_bs'):
    await pg.wait_for_selector('#lock .kinds'); await pg.click(f'.kind input[value={kind}] + span'); await pg.click('#lock button.primary')
    await pg.fill('#lock [name=name]','Taller Prueba'); await pg.fill('#lock [name=phone]','300 555 0101'); await pg.fill('#lock [name=email]',f'dueno{id(pg)}@ejemplo.com'); await pg.fill('#lock [name=pass]','clave123'); await pg.select_option('#lock [name=money]',money); await pg.click('#lock button.primary')
    await pg.wait_for_selector('#lock [name=an]')

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        # ---- teléfono 1 con datos de la versión 1.1
        a=await Phone('tel1',OLD).start(b); pg=a.pg
        await welcome_pass(pg)
        for k,v in [('an','Ana'),('ap','1111'),('tn','Luis'),('tp','2222'),('sn','Pedro'),('sp','3333')]: await pg.fill(f'#lock [name={k}]',v)
        await pg.click('#lock button.primary'); await a.login('Ana','1111')
        await a.go('inventario'); await pg.click('[data-act=newprod]'); await pg.fill('[name=name]','Pantalla A14'); await pg.fill('[name=cost]','15'); await pg.fill('[name=price]','30'); await pg.fill('[name=qty]','4'); await a.ok()
        await a.go('dinero'); await pg.click('[data-act=move][data-id=capital]'); await pg.select_option('[name=type]','aporte'); await pg.fill('[name=amount]','100'); await a.ok()
        await a.go('recibir'); await pg.fill('[name=cname]','María'); await pg.fill('[name=model]','A14'); await pg.click('#intake button.wide'); await pg.wait_for_selector('.ticket')
        from PIL import Image; Image.new('RGB',(900,700),'#357').save('/tmp/foto.jpg'); await pg.set_input_files('[data-photo]','/tmp/foto.jpg'); await pg.wait_for_selector('.photos img')
        # actualizar y conectar
        a.assets=NEW; await pg.goto('about:blank'); await pg.goto(URL); await a.login('Ana','1111')
        await a.go('ajustes'); await pg.click('[data-act=connect]'); await a.connect('MALO-MALO-MALO'); await pg.wait_for_timeout(1500); assert 'no es correcto' in await pg.inner_text('dialog .err'), (await pg.inner_text('dialog .err'), errs)
        await pg.fill('dialog [name=code]',''); await pg.evaluate("document.querySelector('dialog .err').textContent=''"); await pg.screenshot(path='/tmp/shots/s0-conectar.png')
        await pg.click('dialog #create'); await pg.wait_for_selector('dialog[open] .box.code'); CODE[0]=await pg.inner_text('dialog .box.code'); await pg.screenshot(path='/tmp/shots/s0-codigo.png'); await pg.click('dialog [data-close]')
        assert len(CODE[0])==14 and CODE[0]==await a.ev('cloud.code'), CODE
        await a.sync(); assert await a.ev("DB.all('outbox').then(x=>x.length)")==0
        await a.go('ajustes'); assert CODE[0] in await pg.inner_text('main'); await pg.locator('main .box.code').scroll_into_view_if_needed(); await pg.screenshot(path='/tmp/shots/s1-ajustes.png')
        assert not await a.ev("S.users.some(u=>u.pin)")
        print('1 conectado y subido')
        # ---- teléfono 2 (hermano) y 3 (esposa), instalación nueva
        h=await Phone('tel2').start(b); w=await Phone('tel3').start(b)
        for t,who,pin in [(h,'Pedro','3333'),(w,'Ana','1111')]:
            await t.pg.click('#lock [data-act=connect]'); await t.connect(); await t.pg.wait_for_selector('#lock [name=user]')
            await t.pg.select_option('#lock [name=user]',label=who); await t.pg.fill('#lock [name=pin]','0000'); await t.pg.click('#lock button.primary'); await t.pg.wait_for_selector('text=PIN incorrecto')
            await t.login(who,pin); await t.sync()
        assert await h.ev("[S.orders.length,S.products.length,S.movements.length,S.log.length]")==[1,1,0,0], await h.ev("[S.orders.length,S.products.length,S.movements.length,S.log.length]")
        assert await w.ev("Calc.funds(S.orders,S.sales,S.movements,S.cfg.weights).capital")==10000
        assert await w.ev("S.log.some(e=>e.by=='Ana' && e.text.includes('Recibió'))")
        await h.go('ordenes'); await h.pg.click('.row >> text=A14'); await h.pg.wait_for_selector('.photos img')
        print('2 los otros teléfonos descargaron todo lo que les toca')
        # ---- el hermano repara, los demás lo ven
        await h.go('recibir'); await h.pg.fill('[name=cname]','Carlos'); await h.pg.fill('[name=model]','Redmi 12'); await h.pg.click('#intake button.wide'); await h.pg.wait_for_selector('.ticket')
        await h.pg.click('[data-act=part]'); await h.ok(); await h.pg.click('[data-act=price]'); await h.pg.fill('[name=price]','45'); await h.ok(); await h.pg.click('[data-act=deliver]'); await h.ok()
        await h.sync(); await w.sync(); await a.sync()
        o=await w.order('#C0001'); assert o and o['status']=='entregado' and o['priceCents']==4500, o
        for t in (a,w,h): assert await t.ev("Object.values(Calc.stockMap(S.products,S.orders,S.sales))[0]")==3
        assert await w.ev("owedTo(S.users.find(u=>u.name=='Pedro').id)")==1500
        await w.go('actividad'); assert 'Pedro' in await w.pg.inner_text('main'); await w.pg.screenshot(path='/tmp/shots/s2-actividad.png')
        print('3 la reparación del hermano aparece en los otros dos')
        # ---- dos teléfonos cambian la misma orden sin internet
        await a.sync(); await h.sync()
        await h.net(False)
        await a.go('ordenes'); await a.pg.click('.row >> text=A14'); await a.pg.click('[data-act=extra]'); await a.pg.fill('[name=concept]','Flex'); await a.pg.fill('[name=cost]','3'); await a.ok()
        await h.go('ordenes'); await h.pg.click('.row >> text=A14'); await h.pg.click('[data-act=pay]'); await h.pg.fill('dialog [name=amount]','10'); await h.ok()
        await h.go('recibir'); await h.pg.fill('[name=cname]','Sin Señal'); await h.pg.fill('[name=model]','Moto G'); await h.pg.click('#intake button.wide'); await h.pg.wait_for_selector('.ticket')
        await h.sync(); await h.go('inicio'); await h.pg.wait_for_selector('#net.wait >> text=por subir'); await h.pg.screenshot(path='/tmp/shots/s3-sin-internet.png')
        await a.sync()
        await h.net(True); await h.sync(); await a.sync(); await w.sync()
        for t in (a,h,w):
            m=[o for o in await t.ev('S.orders') if o['device']['model']=='A14'][0]
            assert [e['concept'] for e in m['extras']]==['Flex'] and [x['usdCents'] for x in m['payments']]==[1000], (t.name,m)
            assert await t.ev('S.orders.length')==3
        await h.pg.wait_for_selector('#net.ok')
        print('4 sin internet se guarda y al volver se juntan los cambios de ambos')
        # ---- porcentaje y pago cambian desde la administradora
        await w.go('ajustes'); await w.pg.click('button.row:has-text("Pedro")'); await w.pg.select_option('[name=mode]','otro'); await w.pg.fill('[name=custom]','40'); await w.ok()
        await w.go('dinero'); await w.pg.click('.row:has-text("Pedro") [data-act=paytech]'); await w.ok(); await w.sync()
        await h.sync()
        assert await h.ev("[me.weights, paidTo(me.id), owedTo(me.id)]")==[[40,30,30],1500,0]
        assert not await h.ev("S.movements.some(m=>m.fund!='sueldo')")
        await h.go('dinero'); assert await h.pg.inner_text('.hero .big')=='$0,00'
        print('5 porcentaje y pago llegan al técnico, sin ver el dinero del negocio')
        # ---- borrar y desactivar
        await w.go('ordenes'); await w.pg.click('.row >> text=Moto G'); await w.pg.click('[data-act=delorder]'); await w.ok(); await w.sync(); await a.sync(); await h.sync()
        assert [await t.ev('S.orders.length') for t in (a,h,w)]==[2,2,2]
        await h.net(False); await h.pg.reload(); await h.pg.wait_for_selector('#lock [name=user]'); await h.login('Pedro','3333'); await h.net(True)
        await w.go('ajustes'); await w.pg.click('button.row:has-text("Pedro")'); await w.pg.select_option('[name=active]','no'); await w.ok()
        await h.ev("syncNow()"); await h.pg.wait_for_selector('#lock [name=user]')
        assert 'Pedro' not in await h.pg.inner_text('#lock select')
        print('6 borrar, entrar sin internet y desactivar usuario funcionan')
        print('errores:',errs); assert not errs; print('SYNC OK'); await b.close()
asyncio.run(main())
