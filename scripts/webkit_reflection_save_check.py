"""Attach an image through QB Support's reflection box on a saved QB page in WebKit, while older QB tabs keep the
old database open (2026-12-02, 0.1.36). WebKit is what iPad Safari runs.

  /opt/anaconda3/bin/python3 scripts/webkit_reflection_save_check.py CAPTURE.html NEW_CONTENT_JS [--old OLD_CONTENT_JS ...] [--seed-old-image]

All pages share one browser context, so they are tabs of one origin with one IndexedDB, as on the iPad. Each --old
content script runs first in its own tab and draws its reflection box, which opens the database the way that version
does (0.1.33 and 0.1.34 at version 1 and never let go; 0.1.35 asks for version 2 and waits). Then NEW_CONTENT_JS runs
in another tab, a PNG is set on the box's attach input (the same path as choosing a photo), and the script prints the
box's status, the image markers in the editor and what each database holds. The extension API is a stub whose
manifest has no unlimitedStorage, which is how the content script knows it runs in Safari and uses the page database.
--seed-old-image first puts an image numbered 1 into the old database from the first old tab; the new image must
then be saved as number 2, next to it. Exits 1 unless the image was saved and is in the editor. Needs Playwright with WebKit (/opt/anaconda3/bin/python3).
"""
import io, json, sys, urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = 'https://qb.medilink-study.com/Answer/118E36'
CSS = Path(__file__).resolve().parent.parent / 'extension' / 'content.css'

STUB = r"""
(() => {
  window.__errs = [];
  addEventListener('error', e => window.__errs.push('onerror: ' + (e.message || e.error)));
  addEventListener('unhandledrejection', e => window.__errs.push('rejection: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
  const store = {};
  const ev = () => ({ addListener() {}, removeListener() {}, hasListener() { return false; } });
  const api = {
    runtime: { id: 'stub', getURL: p => 'safari-web-extension://stub/' + p, sendMessage: async () => ({}), sendNativeMessage: async () => ({}),
               connect: () => ({ name: 'stub', postMessage() {}, disconnect() {}, onMessage: ev(), onDisconnect: ev() }),
               onMessage: ev(), lastError: undefined, getManifest: () => ({ version: 'stub', permissions: ['storage'] }) },
    storage: { local: { get: async k => { if (k == null) return { ...store }; const ks = Array.isArray(k) ? k : typeof k === 'string' ? [k] : Object.keys(k);
                        const o = {}; for (const x of ks) if (x in store) o[x] = store[x]; return o; },
                        set: async o => { Object.assign(store, o); }, remove: async k => { for (const x of [].concat(k)) delete store[x]; } },
               onChanged: ev() },
    i18n: { getMessage: () => '', getUILanguage: () => 'ja' },
  };
  const cb = f => (...args) => { const last = args[args.length - 1]; const hasCb = typeof last === 'function';
    const pr = f(...(hasCb ? args.slice(0, -1) : args)); if (hasCb) { pr.then(v => last(v), () => last(undefined)); return; } return pr; };
  for (const m of ['get', 'set', 'remove']) api.storage.local[m] = cb(api.storage.local[m]);
  api.runtime.sendMessage = cb(api.runtime.sendMessage);
  window.browser = api; window.chrome = api;
  // The page after answering: the reflection box goes under the explanation.
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('answerSection')?.insertAdjacentHTML('afterbegin', '<div>正解：c</div>');
    document.querySelector('.question-content')?.insertAdjacentHTML('afterend', '<div id="resultcontent"><p>解説</p><p>心窩部から右下腹部へ移る痛みは虫垂炎を疑う。</p></div>');
  }, true);
})();
"""

DATABASES = """async () => {
  const out = {};
  for (const d of await indexedDB.databases()) {
    const db = await new Promise((resolve) => { const q = indexedDB.open(d.name); q.onsuccess = () => resolve(q.result);
      q.onerror = q.onblocked = () => resolve(null); setTimeout(() => resolve(null), 1500); });
    if (!db) { out[d.name] = { version: d.version, readable: false }; continue; }
    const stores = {};
    for (const s of db.objectStoreNames) {
      stores[s] = await new Promise((resolve) => { const r = db.transaction(s, 'readonly').objectStore(s).getAllKeys();
        r.onsuccess = () => resolve(r.result.map(String)); r.onerror = () => resolve('error'); });
      if (s === 'questions') stores['questions:images'] = await new Promise((resolve) => {
        const r = db.transaction(s, 'readonly').objectStore(s).getAll(); r.onsuccess = () => resolve(r.result.flatMap(v => Object.keys(v || {}))); r.onerror = () => resolve('error'); });
    }
    out[d.name] = { version: db.version, stores };
    db.close();
  }
  return out;
}"""

def png():
    from PIL import Image
    buf = io.BytesIO()
    Image.new('RGB', (64, 48), (200, 40, 40)).save(buf, 'PNG')
    return buf.getvalue()

def open_tab(context, html, files_dir, script_path):
    page = context.new_page()
    logs = []
    page.on('console', lambda m: logs.append(f'{m.type}: {m.text}'[:240]) if m.type in ('error', 'warning') or 'QB_SUPPORT' in m.text else None)
    def route(r):
        u = r.request.url
        if u.split('#')[0] == URL:
            return r.fulfill(status=200, content_type='text/html; charset=utf-8', body=html)
        name = urllib.parse.unquote(urllib.parse.urlparse(u).path).split('/')[-1]
        local = files_dir / name
        if u.startswith('https://qb.medilink-study.com/') and local.exists() and not name.endswith('.js'):
            return r.fulfill(status=200, content_type='text/css' if name.endswith('.css') else 'application/octet-stream', body=local.read_bytes())
        return r.abort()
    page.route('**/*', route)
    page.add_init_script(STUB)
    page.goto(URL, wait_until='domcontentloaded')
    page.add_style_tag(content=CSS.read_text())
    page.evaluate("code => { try { (0, eval)(code); } catch (e) { window.__errs.push('content.js: ' + (e.stack || e)); } }", Path(script_path).read_text())
    page.wait_for_selector('#qb-support-reflection .qb-support-reflection-editor', timeout=15000)
    page.wait_for_timeout(2500)  # the box's first reads (and, in an old tab, its database open) settle
    return page, logs

def main():
    args = sys.argv[1:]
    olds = [args[i + 1] for i, a in enumerate(args) if a == '--old']
    positional = [a for i, a in enumerate(args) if not a.startswith('--') and (i == 0 or args[i - 1] != '--old')]
    capture, new_js = Path(positional[0]), positional[1]
    html = capture.read_text(encoding='utf-8', errors='replace')
    files_dir = capture.with_name(capture.stem + '_files')
    with sync_playwright() as p:
        browser = p.webkit.launch()
        context = browser.new_context(viewport={'width': 1366, 'height': 1024})
        old_tabs = [open_tab(context, html, files_dir, js) for js in olds]
        if '--seed-old-image' in args and old_tabs:
            # What a 0.1.33 or 0.1.34 tab leaves behind: an image already numbered 1 in the old database.
            old_tabs[0][0].evaluate("""() => new Promise((resolve, reject) => {
              const q = indexedDB.open('qb_support_reflection_images', 1);
              q.onupgradeneeded = () => q.result.createObjectStore('questions');
              q.onsuccess = () => { const tx = q.result.transaction('questions', 'readwrite');
                tx.objectStore('questions').put({ 'QB_118E36_reflection_1.png': { imageName: 'QB_118E36_reflection_1.png', sha256: 'seeded',
                  imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=', questionId: '118E36' } }, 'qb_support_reflection_images_v1:118E36');
                tx.oncomplete = () => resolve(); };
              q.onerror = () => reject(q.error); })""")
        page, logs = open_tab(context, html, files_dir, new_js)
        before = page.evaluate(DATABASES)
        page.set_input_files('#qb-support-reflection input[type="file"]', files=[{'name': 'photo.png', 'mimeType': 'image/png', 'buffer': png()}])
        started = page.evaluate('Date.now()')
        page.wait_for_function("""() => { const s = document.querySelector('#qb-support-reflection .qb-support-reflection-status')?.textContent || '';
          return !s.includes('画像保存中'); }""", timeout=45000, polling=200)
        state = page.evaluate("""() => ({
          status: document.querySelector('#qb-support-reflection .qb-support-reflection-status')?.textContent || '',
          notice: document.getElementById('qb-support-reflection-notice')?.textContent || '',
          inline: [...document.querySelectorAll('#qb-support-reflection .qb-support-reflection-inline-image')].map(n => n.dataset.imageName || n.getAttribute('data-image-name') || n.textContent.slice(0, 60)),
          errs: window.__errs })""")
        state['seconds'] = round((page.evaluate('Date.now()') - started) / 1000, 1)
        page.wait_for_timeout(1500)
        state['databases_before'] = before
        state['databases_after'] = page.evaluate(DATABASES)
        state['old_tabs'] = len(old_tabs)
        state['logs'] = [l for l in logs if 'reflection' in l or 'error' in l][:12]
        browser.close()
    saved_names = [n for db in state['databases_after'].values() if isinstance(db.get('stores'), dict)
                   for n in db['stores'].get('questions:images', []) if n.endswith('.png')]
    if '--seed-old-image' in args:
        saved_names = [n for n in saved_names if not n.endswith('_reflection_1.png')] if 'QB_118E36_reflection_2.png' in saved_names else []
    ok = bool(state['inline']) and bool(saved_names) and '失敗' not in state['status'] + state['notice'] and '終わりませんでした' not in state['status'] + state['notice']
    print(json.dumps(state, ensure_ascii=False, indent=1))
    print('RESULT', 'PASS' if ok else 'FAIL', f"in {state['seconds']} s with {len(olds)} older tab(s)")
    sys.exit(0 if ok else 1)

main()
