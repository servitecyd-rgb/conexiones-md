# Cuenta del taller en el teléfono: crear con correo y contraseña, entrar desde otro teléfono (con y sin nube), cambiar contraseña.
# Antes: ./server/local_reset.sh      Capturas en /tmp/cuenta
import asyncio, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import prueba
from prueba import Phone, sql, errs, async_playwright
prueba.SHOTS = SHOTS = pathlib.Path('/tmp/cuenta'); SHOTS.mkdir(exist_ok=True)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # ---- crear el taller con cuenta
        a = await Phone('tel1').start(b); pg = a.pg
        await pg.wait_for_selector('#lock [data-login]'); await a.shot('a-bienvenida')
        await pg.click('.kind input[value=motos] + span'); await pg.click('#lock button.primary')
        await pg.fill('#lock [name=name]', 'Moto Taller Prueba'); await pg.fill('#lock [name=phone]', '300 111 2233')
        await pg.fill('#lock [name=email]', 'malo'); await pg.click('#lock button.primary')
        assert 'Escribe tu correo' in await pg.inner_text('#lock .err')
        await pg.fill('#lock [name=email]', 'Dueno.Moto@Ejemplo.com'); await pg.fill('#lock [name=pass]', '123'); await pg.click('#lock button.primary')
        assert 'mínimo 6' in await pg.inner_text('#lock .err')
        await pg.fill('#lock [name=pass]', 'motos2026'); await a.shot('b-crear-con-cuenta', True)
        await pg.click('#lock button.primary'); await a.users()
        shop = await a.ev('lic.shop'); assert await a.ev('lic.email') == 'dueno.moto@ejemplo.com'
        assert sql('select email from app.accounts where shop_id = %s', shop) == [('dueno.moto@ejemplo.com',)]
        await a.go('ajustes'); await pg.wait_for_selector('text=Cuenta: dueno.moto@ejemplo.com'); await a.shot('c-ajustes-cuenta')
        # el mismo correo no crea otro taller
        x = await Phone('tel-x').start(b)
        await x.pg.click('.kind input[value=motos] + span'); await x.pg.click('#lock button.primary')
        await x.pg.fill('#lock [name=name]', 'Otro'); await x.pg.fill('#lock [name=phone]', '300 999 8877')
        await x.pg.fill('#lock [name=email]', 'dueno.moto@ejemplo.com'); await x.pg.fill('#lock [name=pass]', 'loquesea'); await x.pg.click('#lock button.primary')
        await x.pg.wait_for_selector('#lock .err:has-text("Ese correo ya tiene un taller")')
        print('a crear el taller con correo y contraseña; el correo no se repite')

        # ---- entrar desde otro teléfono SIN nube: misma licencia, empieza de nuevo
        c = await Phone('tel2').start(b); await c.pg.click('#lock [data-login]')
        await c.pg.fill('#lock [name=email]', 'dueno.moto@ejemplo.com'); await c.pg.fill('#lock [name=pass]', 'mala'); await c.pg.click('#lock button.primary')
        await c.pg.wait_for_selector('#lock .err:has-text("Correo o contraseña incorrectos")'); await c.shot('d-entrar-error')
        await c.pg.fill('#lock [name=pass]', 'motos2026'); await c.pg.click('#lock button.primary')
        await c.pg.wait_for_selector('#lock h2:has-text("Hola de nuevo")'); await c.shot('e-hola-de-nuevo')
        assert await c.ev('lic.shop') == shop
        await c.pg.click('.kind input[value=motos] + span'); await c.pg.click('#lock button.primary')
        assert await c.pg.locator('#lock [name=email]').count() == 0 and await c.pg.input_value('#lock [name=name]') == 'Moto Taller Prueba'
        await c.pg.click('#lock button.primary'); await c.users()
        assert (await c.lic())['state'] == 'prueba' and sql('select count(*) from app.licenses')[0][0] == 1
        print('b entrar sin nube: el mismo taller y la misma licencia en el teléfono nuevo')

        # ---- con nube: el teléfono nuevo baja todo y entra con su PIN
        await a.receive('NKD 125 de prueba')
        await a.go('ajustes'); await pg.click('[data-act=connect]'); await pg.click('dialog #create'); await pg.wait_for_selector('dialog[open] .box.code'); await pg.click('dialog [data-close]')
        await a.ev('syncNow()'); await a.ev('syncNow()')
        d = await Phone('tel3').start(b); await d.pg.click('#lock [data-login]')
        await d.pg.fill('#lock [name=email]', 'dueno.moto@ejemplo.com'); await d.pg.fill('#lock [name=pass]', 'motos2026'); await d.shot('f-entrar')
        await d.pg.click('#lock button.primary'); await d.pg.wait_for_selector('#lock [name=user]'); await d.shot('g-elige-usuario')
        await d.login('Marta', '1111'); await d.ev('syncNow()'); await d.ev('syncNow()'); await d.go('inicio')
        assert await d.ev("S.orders.length") == 1 and await d.ev('lic.shop') == shop
        await a.ev('syncNow()'); assert (await a.ev('connected()'))  # el teléfono principal sigue conectado
        print('c entrar con nube: baja las órdenes y entra con su PIN; el principal sigue')

        # ---- cambiar contraseña desde Ajustes
        await d.go('ajustes'); await d.pg.click('[data-act=account]'); await d.pg.fill('dialog [name=old]', 'mala'); await d.pg.fill('dialog [name=pass]', 'nueva2027')
        await d.pg.click('dialog footer .btn'); await d.pg.wait_for_selector('dialog .err:has-text("no es correcta")')
        await d.pg.fill('dialog [name=old]', 'motos2026'); await d.shot('h-cambiar-clave'); await d.pg.click('dialog footer .btn')
        await d.pg.wait_for_selector('dialog[open]', state='hidden')
        from mockapi import call
        assert call('tm_sign_in', {'p_email': 'dueno.moto@ejemplo.com', 'p_pass': 'nueva2027'})['ok']
        print('d cambiar la contraseña desde Ajustes')
        print('errores:', errs); assert not errs; print('CUENTA OK'); await b.close()
asyncio.run(main())
