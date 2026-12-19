# Ícono provisional de Mi Taller: llave inglesa naranja (forma del ícono "build" de Material, licencia Apache 2.0)
# Uso: python3 tools/iconos.py "$PWD"   (desde mitaller-pro/; regenera todos los íconos de la PWA y del APK)
import asyncio, sys, pathlib
from playwright.async_api import async_playwright
ROOT = pathlib.Path(sys.argv[1])
WRENCH = 'M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z'
def svg(size, scale, bg=True):
    s = size * scale / 24; off = (size - 24 * s) / 2
    back = f'<rect width="{size}" height="{size}" fill="#0a0e14"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}">{back}<g transform="translate({off},{off}) scale({s})"><path d="{WRENCH}" fill="#ff7a1a"/></g></svg>'
JOBS = [('app/icons/icon-512.png', 512, .62, True), ('app/icons/icon-192.png', 192, .62, True), ('app/icons/icon-180.png', 180, .62, True),
        ('app/icons/maskable-512.png', 512, .44, True)]
for d, px in [('mdpi', 1), ('hdpi', 1.5), ('xhdpi', 2), ('xxhdpi', 3), ('xxxhdpi', 4)]:
    JOBS += [(f'android/res/mipmap-{d}/ic_launcher.png', int(48 * px), .62, True), (f'android/res/mipmap-{d}/ic_front.png', int(108 * px), .40, False)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page()
        for path, size, scale, bg in JOBS:
            await pg.set_viewport_size({'width': size, 'height': size})
            await pg.set_content(f'<body style="margin:0;background:transparent">{svg(size, scale, bg)}</body>')
            await pg.locator('svg').screenshot(path=str(ROOT / path), omit_background=True)
        await b.close()
asyncio.run(main())
