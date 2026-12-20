# El administrador ve el resumen de cada técnico; los técnicos no
import asyncio, mimetypes, pathlib
from playwright.async_api import async_playwright
import sys as _s; _s.path.insert(0,str(pathlib.Path(__file__).resolve().parent)); from fakeserver import fake_cloud
A=pathlib.Path(str(pathlib.Path(__file__).resolve().parent.parent/'app')); URL='https://mitaller.conexionesmd.app/index.html'
async def welcome_pass(pg, kind='celulares', money='usd_bs'):
    await pg.wait_for_selector('#lock .kinds'); await pg.click(f'.kind input[value={kind}] + span'); await pg.click('#lock button.primary')
    await pg.fill('#lock [name=name]','Taller Prueba'); await pg.fill('#lock [name=phone]','300 555 0101'); await pg.fill('#lock [name=email]','dueno@ejemplo.com'); await pg.fill('#lock [name=pass]','clave123'); await pg.select_option('#lock [name=money]',money); await pg.click('#lock button.primary')
    await pg.wait_for_selector('#lock [name=an]')

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,locale='es-VE')
        async def app(route):
            f=A/(route.request.url.split('conexionesmd.app/')[1].split('#')[0] or 'index.html')
            await route.fulfill(body=f.read_bytes(),content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
        await ctx.route('https://mitaller.conexionesmd.app/**',app)
        await fake_cloud(ctx)
        await ctx.add_init_script("window.Android={share:()=>true,get:(u,id)=>setTimeout(()=>netReply(id,JSON.stringify({promedio:939.32,fechaActualizacion:'2026-12-11'})),10)}")
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.set_default_timeout(8000)
        await pg.goto(URL)
        await welcome_pass(pg)
        await pg.click('[data-addworker]')
        for k,v in [('an','Carla'),('ap','1111'),('wn0','José'),('wp0','2222'),('wn1','Andrés'),('wp1','3333')]: await pg.fill(f'#lock [name={k}]',v)
        await pg.click('#lock button.primary')
        async def login(n,pin):
            await pg.select_option('#lock [name=user]',label=n); await pg.fill('#lock [name=pin]',pin); await pg.click('#lock button.primary'); await pg.wait_for_selector('#lock',state='hidden')
        await login('Carla','1111')
        ids=await pg.evaluate("""async()=>{ const t=n=>S.users.find(u=>u.name===n); const now=Date.now(); let k=1;
          for (const [who,cost,when] of [['Andrés',0,now],['Andrés',500,now-3*864e5],['José',0,now]]) {
            const c={id:'c'+k,name:'Cliente'+k,createdAt:now}; await DB.put('clients',c);
            await DB.put('orders',{id:'o'+k,number:k,createdAt:now,clientId:c.id,techId:t(who).id,device:{brand:'Samsung',model:'A'+k},status:'entregado',work:'',priceCents:2000,parts:[],extras:cost?[{id:uid(),concept:'x',costCents:cost}]:[],payments:[{id:uid(),at:now,method:'Efectivo $',currency:'USD',amount:2000,usdCents:2000}],photos:[],deliveredAt:when}); k++; }
          for (const s of ['orders','clients']) S[s]=await DB.all(s); return [t('Andrés').id,t('José').id]; }""")
        async def split(): return await pg.eval_on_selector_all('.split dd','x=>x.map(e=>e.textContent)')
        await pg.goto(URL+'#/dinero'); await pg.click('a.tech:has-text("Andrés")'); await pg.wait_for_selector('h2:has-text("A Andrés se le debe")')
        await pg.click('[data-range="0"]'); print('Andrés hoy',await split()); assert await split()==['$0,00','$10,00','$5,00','$5,00']
        await pg.click('[data-range="6"]'); print('Andrés 7 días',await split()); assert await split()==['$5,00','$17,50','$8,75','$8,75']
        assert await pg.locator('.row.day').count()==2
        await pg.screenshot(path='/tmp/shots/r1-resumen.png',full_page=True)
        await pg.goto(URL+'#/tecnico/'+ids[1]); await pg.wait_for_selector('h2:has-text("A José se le debe")'); print('José',await split()); assert await split()==['$0,00','$10,00','$5,00','$5,00']
        await pg.click('[data-act=paytech]'); await pg.click('dialog footer .btn'); await pg.wait_for_selector('dialog[open]',state='hidden')
        assert '$0,00' in await pg.inner_text('.hero .big')
        await pg.goto(URL+'#/recibir'); assert 'Zelle' not in await pg.inner_text('#intake')
        await pg.evaluate('signIn()'); await login('Andrés','3333'); await pg.goto(URL+'#/tecnico/'+ids[1]); await pg.wait_for_timeout(300)
        assert 'se le debe' not in await pg.inner_text('main')
        assert not errs, errs; print('RESUMEN OK'); await b.close()
asyncio.run(main())
