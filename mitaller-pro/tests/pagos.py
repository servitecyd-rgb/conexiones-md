# Pagar dentro de la app: datos de pago del dueño, subir comprobante, en revisión, WhatsApp a la hora, aprobado/rechazado.
# Eliminar la cuenta desde el teléfono. Antes: ./server/local_reset.sh      Capturas en /tmp/pagos
import asyncio, pathlib, sys, uuid
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import prueba
from prueba import Phone, sql, errs, async_playwright, call, shift
prueba.SHOTS = SHOTS = pathlib.Path('/tmp/pagos'); SHOTS.mkdir(exist_ok=True)
OWNER = str(uuid.uuid4())
adm = lambda fn, body=None: call(fn, body or {}, OWNER)

async def main():
    from PIL import Image
    Image.new('RGB', (1200, 2000), '#e8f5e9').save('/tmp/comprobante.jpg')
    sql('insert into app.owners (user_id, note) values (%s, %s)', OWNER, 'dueño de prueba')
    async with async_playwright() as p:
        b = await p.chromium.launch()
        a = await Phone('pagos1').start(b); pg = a.pg
        await a.biz('300 444 5566'); await a.users()
        shop = await a.ev('lic.shop')
        # sin datos de pago del dueño: ofrece WhatsApp
        await a.go('ajustes'); await pg.click('[data-act=license]'); await pg.click('[data-pay="30"]')
        await pg.wait_for_selector('dialog >> text=Pedir datos de pago por WhatsApp'); await pg.click('dialog [data-close]')
        # el dueño pone sus datos de pago en el panel
        adm('tm_admin_pay_method_save', {'p_id': None, 'p_name': 'Nequi', 'p_details': '300 000 0000\nA nombre de Mi Taller'})
        adm('tm_admin_pay_method_save', {'p_id': None, 'p_name': 'Binance', 'p_details': 'Pay ID 123456789'})
        await pg.click('[data-act=license]'); await pg.wait_for_selector('[data-pay="30"]'); await a.shot('a-licencia')
        await pg.click('[data-pay="30"]'); await pg.wait_for_selector('dialog .paym')
        assert await pg.locator('dialog .paym').count() == 2 and '300 000 0000' in await pg.inner_text('dialog')
        await pg.click('dialog footer .btn'); assert 'Sube la foto' in await pg.inner_text('dialog .err')
        await pg.select_option('dialog [name=method]', 'Binance'); await pg.fill('dialog [name=reference]', 'TX-9981')
        await pg.set_input_files('dialog [data-proof]', '/tmp/comprobante.jpg'); await pg.wait_for_selector('dialog img.proof:not([hidden])')
        await a.shot('b-pagar', True)
        await pg.click('dialog footer .btn'); await pg.wait_for_selector('dialog .paybox:has-text("Comprobante enviado")')
        assert await pg.locator('dialog [data-pay]').count() == 0 and 'aquí aparece un botón' in await pg.inner_text('dialog .paybox')
        await a.shot('c-en-revision')
        row = sql('select days, method, reference, status, length(proof) from app.payments where shop_id = %s', shop)[0]
        assert row[:4] == (30, 'Binance', 'TX-9981', 'pendiente') and 5000 < row[4] < 1200000, row
        await pg.click('dialog [data-close]'); await a.go('inicio'); await pg.wait_for_selector('.alert:has-text("Comprobante de pago en revisión")')
        print('a datos de pago, comprobante subido y en revisión')
        # pasada 1 hora sin revisar: botón de WhatsApp
        sql("update app.payments set created_at = now() - interval '61 minutes' where shop_id = %s", shop)
        await a.go('ajustes'); await pg.click('[data-act=license]')
        await pg.wait_for_selector('dialog a:has-text("Escríbenos por WhatsApp")')
        href = await pg.get_attribute('dialog a:has-text("Escríbenos por WhatsApp")', 'href')
        assert 'wa.me/573242740776' in href and 'TX-9981' in href and shop in href, href
        await a.shot('d-whatsapp-a-la-hora')
        await pg.click('dialog [data-close]')
        print('b a la hora sin validar aparece WhatsApp con los datos del pago')
        # el dueño lo aprueba: la app se entera sola y suma 30 días
        before = await a.ev('lic.ends')
        pid = adm('tm_admin_payments')['payments'][0]['id']; adm('tm_admin_pay_review', {'p_id': pid, 'p_ok': True})
        await a.ev('checkPay()'); await pg.wait_for_selector('#toast.on:has-text("Pago aprobado")')
        assert abs(await a.ev('lic.ends') - (before + 30 * 864e5)) < 120e3 and (await a.lic())['state'] == 'activa'
        await a.go('ajustes'); await pg.click('[data-act=license]'); await pg.wait_for_selector('dialog .paybox.good'); await a.shot('e-aprobado')
        await pg.click('dialog [data-close]')
        print('c aprobado: la licencia se activa sola')
        # otro pago rechazado: ve el motivo y puede volver a pagar
        await pg.click('[data-act=license]'); await pg.click('[data-pay="365"]'); await pg.wait_for_selector('dialog .paym')
        await pg.set_input_files('dialog [data-proof]', '/tmp/comprobante.jpg'); await pg.click('dialog footer .btn'); await pg.wait_for_selector('dialog .paybox')
        pid = adm('tm_admin_payments')['payments'][0]['id']; adm('tm_admin_pay_review', {'p_id': pid, 'p_ok': False, 'p_note': 'El valor no coincide.'})
        await pg.click('dialog [data-close]'); await pg.click('[data-act=license]')
        await pg.wait_for_selector('dialog .paybox.bad:has-text("El valor no coincide")')
        assert await pg.locator('dialog [data-pay]').count() == 2
        await a.shot('f-rechazado')
        await pg.click('dialog [data-close]')
        print('d rechazado: ve el motivo y puede pagar otra vez')

        # ---- eliminar la cuenta
        await a.go('ajustes'); await pg.click('[data-act=delaccount]'); await pg.wait_for_selector('dialog [name=confirm]')
        await a.shot('g-eliminar')
        await pg.fill('dialog [name=pass]', 'clave123'); await pg.fill('dialog [name=confirm]', 'borrar'); await pg.click('dialog footer .btn')
        assert 'ELIMINAR' in await pg.inner_text('dialog .err')
        await pg.fill('dialog [name=pass]', 'mala'); await pg.fill('dialog [name=confirm]', 'eliminar'); await pg.click('dialog footer .btn')
        await pg.wait_for_selector('dialog .err:has-text("no es correcta")')
        assert sql('select count(*) from app.licenses where shop_id = %s', shop)[0][0] == 1
        await pg.fill('dialog [name=pass]', 'clave123'); await pg.click('dialog footer .btn')
        await pg.wait_for_selector('#lock .kinds')  # vuelve a la bienvenida, vacío
        assert await a.ev('S.orders.length + S.users.length') == 0 and await a.ev('lic') is None
        assert sql('select count(*) from app.licenses where shop_id = %s', shop)[0][0] == 0 and sql('select count(*) from app.payments where shop_id = %s', shop)[0][0] == 0
        assert sql("select count(*) from app.accounts where email = 'pagos1@ejemplo.com'")[0][0] == 0
        await a.shot('h-bienvenida-vacia')
        print('e eliminar cuenta: pide ELIMINAR y la contraseña; borra servidor y teléfono')
        assert not errs, errs
        print('PAGOS EN LA APP OK')
        await b.close()

asyncio.run(main())
