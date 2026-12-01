"""Run a tests/*.html page in WebKit (what iPad Safari runs) and Chromium, over http, and print its #result.

  npx esbuild src/lib/pageImageDb.ts --bundle --format=iife --global-name=PageImg --outfile=tests/_pageimg.js
  /opt/anaconda3/bin/python3 scripts/dom_test.py tests/page_image_db_blocked_dom_test.html [...]

Exits 1 unless every page prints PASS in both engines. Needs Playwright with WebKit and Chromium.
"""
import asyncio, functools, http.server, sys, threading
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent

async def main(pages):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    handler.log_message = lambda *args: None
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    failed = 0
    async with async_playwright() as p:
        for engine in ('webkit', 'chromium'):
            browser = await getattr(p, engine).launch()
            for page_path in pages:
                page = await browser.new_page()
                await page.goto(f'http://127.0.0.1:{server.server_address[1]}/{page_path}')
                await page.wait_for_function("document.getElementById('result').textContent !== 'RUNNING'", timeout=60000)
                text = await page.inner_text('#result')
                failed += not text.startswith('PASS')
                print(f'{engine} {page_path}: {text}')
                await page.close()
            await browser.close()
    server.shutdown()
    return failed

if __name__ == '__main__':
    sys.exit(1 if asyncio.run(main(sys.argv[1:])) else 0)
