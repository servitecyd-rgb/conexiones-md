# Plantillas de taller y monedas: bienvenida, recepción y datos en cada tipo
import asyncio, mimetypes, pathlib, sys
from playwright.async_api import async_playwright
APP=pathlib.Path(str(pathlib.Path(__file__).resolve().parent.parent/'app')); URL='https://mitaller.conexionesmd.app/index.html'; errs=[]
SHOTS=pathlib.Path('/tmp/pro'); SHOTS.mkdir(exist_ok=True)
async def phone(b):
    ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,locale='es-CO')
    async def app(route):
        f=APP/(route.request.url.split('conexionesmd.app/')[1].split('#')[0] or 'index.html')
        await route.fulfill(body=f.read_bytes(),content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
    await ctx.route('https://mitaller.conexionesmd.app/**',app)
    async def api(route):  # el servidor no se usa aquí: la licencia responde "sin registrar" y la app sigue con lo local
        cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}
        if route.request.method=='OPTIONS': return await route.fulfill(status=204,headers=cors)
        await route.fulfill(status=200,content_type='application/json',headers=cors,body='{"ok":false,"error":"taller"}')
    await ctx.route('https://*.supabase.co/**',api)
    await ctx.add_init_script("window.Android={share:()=>true,get:(u,id)=>setTimeout(()=>netReply(id,JSON.stringify({promedio:939.32,fechaActualizacion:'2026-12-11'})),10)}")
    pg=await ctx.new_page(); pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: m.type=='error' and errs.append(m.text)); pg.set_default_timeout(6000)
    await pg.goto(URL); return pg
async def welcome(pg,kind,money,name='Taller El Rápido',color='naranja'):
    await pg.click(f'.kind input[value={kind}] + span'); await pg.click('#lock button.primary')
    await pg.fill('#lock [name=name]',name); await pg.fill('#lock [name=phone]','300 123 4567'); await pg.select_option('#lock [name=money]',money)
    await pg.click(f'.swatches input[value={color}] + span'); await pg.click('#lock button.primary')
    for k,v in [('an','Marta'),('ap','1111'),('tn','Pedro'),('tp','2222')]: await pg.fill(f'#lock [name={k}]',v)
    await pg.click('#lock button.primary')
    await pg.select_option('#lock [name=user]',label='Marta'); await pg.fill('#lock [name=pin]','1111'); await pg.click('#lock button.primary'); await pg.wait_for_selector('#lock',state='hidden')
CASES={ # tipo: (moneda, campos que se llenan, precio escrito, lo que debe verse)
 'celulares':('usd_bs',{'brand':'Samsung','model':'A14'},'35','$35,00'),
 'computadores':('usd',{'brand':'HP','model':'Pavilion 15','imei':'SN123'},'40','$40,00'),
 'motos':('cop',{'plate':'abc12d','brand':'Honda','model':'CB 190','km':'25000'},'80.000','$80.000'),
 'carros':('cop',{'plate':'xyz123','brand':'Chevrolet','model':'Spark GT','year':'2018'},'350.000','$350.000'),
 'electro':('mxn',{'brand':'LG','model':'GR-400','address':'Calle 5 #3-20'},'1200.50','$1,200.50' ),
 'bicicletas':('pen',{'brand':'GW','size':'Rin 29'},'60','S/60.00'),
 'otro':('cop',{'type':'Licuadora','brand':'Oster'},'25.000','$25.000'),
}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        for kind,(money,vals,price,shown) in CASES.items():
            pg=await phone(b)
            await pg.wait_for_selector('#lock .kinds'); assert 'Bienvenido' in await pg.inner_text('#lock')
            await welcome(pg,kind,money,color={'motos':'azul','carros':'rojo','bicicletas':'verde'}.get(kind,'naranja'))
            nav=await pg.inner_text('#nav'); noun=await pg.evaluate('W.Nouns()')
            assert noun in nav, (nav,noun)
            await pg.goto(URL+'#/recibir'); await pg.fill('[name=cname]','Cliente Prueba')
            for k,v in vals.items():
                loc=pg.locator(f'#intake [name={k}]')
                await loc.fill(v)
            await pg.locator('#intake .chips label').first.click()
            await pg.screenshot(path=SHOTS/f'{kind}-recibir.png',full_page=True)
            await pg.click('#intake button.wide'); await pg.wait_for_selector('.ticket')
            title=await pg.inner_text('.ticket h2'); print(kind,'->',title)
            await pg.click('[data-act=price]'); await pg.fill('dialog [name=price]',price); await pg.click('dialog footer .btn'); await pg.wait_for_selector('dialog[open]',state='hidden')
            txt=await pg.inner_text('.box.price'); assert shown in txt.replace('\u00a0',' '), (kind,txt)
            assert await pg.evaluate('S.orders[0].priceCents')==int(round(float(price.replace('.','') if money=='cop' else price)*100)), (kind, await pg.evaluate('S.orders[0].priceCents'))
            if money!='usd_bs': assert not await pg.locator('.rate').count()
            else: assert await pg.locator('.rate').count()
            st=await pg.eval_on_selector_all('[data-status] option','x=>x.map(e=>e.textContent)'); print('  estados:',st)
            await pg.screenshot(path=SHOTS/f'{kind}-orden.png',full_page=True)
            await pg.goto(URL+'#/inicio'); await pg.wait_for_timeout(200); await pg.screenshot(path=SHOTS/f'{kind}-inicio.png')
            await pg.goto(URL+'#/ordenes'); await pg.click('.row'); await pg.wait_for_selector('.ticket')
            await pg.click('[data-act=receipt]') if await pg.locator('[data-act=receipt]').count() else None
            await pg.context.close()
        print('errores:',errs); assert not errs; print('PRO OK'); await b.close()
asyncio.run(main())
