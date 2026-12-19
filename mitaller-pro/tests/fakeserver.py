# Servidor de licencias simulado para las pruebas que no usan la base local: al crear el taller responde "prueba de 15 días".
import json, time
async def fake_cloud(ctx):
    async def api(route):
        cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}
        if route.request.method == 'OPTIONS': return await route.fulfill(status=204, headers=cors)
        now = int(time.time() * 1000); fn = route.request.url.split('/rpc/')[1]
        lic = {'shop': 'tallerprueba', 'trial': True, 'paid': False, 'ends': now + 15 * 864e5, 'now': now, 'tries': 5, 'status': 'prueba'}
        body = {'ok': True, 'license': lic} if fn in ('tm_register', 'tm_license') else {'ok': False, 'error': 'prueba'}
        await route.fulfill(status=200, content_type='application/json', headers=cors, body=json.dumps(body))
    await ctx.route('https://*.supabase.co/**', api)
