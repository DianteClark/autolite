"""Render the app icon (icon-render.html) and save it at the sizes phones need.
Run from the repo root with a local server on :8765 (python3 -m http.server 8765)."""
import asyncio, base64, io
from PIL import Image
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page()
        pg.on('pageerror', lambda e: print('error', e))
        await pg.goto('http://localhost:8765/icon-render.html')
        await pg.wait_for_function('window.iconReady', timeout=60000)
        data = await pg.evaluate("document.getElementById('c').toDataURL('image/png')")
        await b.close()
    im = Image.open(io.BytesIO(base64.b64decode(data.split(',')[1]))).convert('RGB')
    im.save('assets/icons/icon-1024.png')
    for s in (512, 192, 180):
        im.resize((s, s), Image.LANCZOS).save(f'assets/icons/icon-{s}.png')
    # maskable: Android crops to a circle, so shrink into the safe zone on the same background
    m = Image.new('RGB', (512, 512), im.getpixel((4, 4)))
    m.paste(im.resize((410, 410), Image.LANCZOS), (51, 51))
    m.save('assets/icons/icon-maskable-512.png')
    print('icons saved')

asyncio.run(main())
