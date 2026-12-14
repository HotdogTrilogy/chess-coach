"""Shared test setup: serves the site locally, answers CDN requests from dev/node_modules,
swaps Supabase for a stand-in (guest mode only), and loads a few games as a guest."""
import asyncio, os, subprocess, sys, threading, http.server, functools, socketserver
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEV = os.path.join(ROOT, 'dev')
NM = os.path.join(DEV, 'node_modules')
OUT = os.path.join(DEV, 'out'); os.makedirs(OUT, exist_ok=True)
PORT = 8766
CDN = {
    'chess.js@1.4.0/dist/esm/chess.js': os.path.join(NM, 'chess.js/dist/esm/chess.js'),
    'chessground@9.2.1/dist/chessground.min.js': os.path.join(NM, 'chessground/dist/chessground.min.js'),
    '@supabase/supabase-js@2/+esm': os.path.join(DEV, 'supabase-stub.js'),
}

def ensure_deps():
    if not os.path.exists(os.path.join(NM, 'chess.js')):
        subprocess.run(['npm', 'install', '--silent'], cwd=DEV, check=True)

def serve():
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    socketserver.TCPServer.allow_reuse_address = True
    try:
        srv = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT))
    except OSError:
        return  # already running
    threading.Thread(target=srv.serve_forever, daemon=True).start()

async def route(r):
    url = r.request.url
    for key, path in CDN.items():
        if key in url:
            return await r.fulfill(path=path, content_type='application/javascript')
    if url.startswith(f'http://localhost:{PORT}') or url.startswith(f'http://127.0.0.1:{PORT}'):
        return await r.continue_()
    return await r.abort()  # nothing else leaves the test browser

# A short game where "me" (Black) misses a mate threat: makes at least one puzzle
GAMES = '''[Event "Test"]
[White "opp"]
[Black "me"]
[Result "1-0"]
[Date "2026.12.01"]
[TimeControl "600"]
[WhiteElo "1500"]
[BlackElo "1500"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0

[Event "Test"]
[White "me"]
[Black "opp"]
[Result "0-1"]
[Date "2026.12.02"]
[TimeControl "600"]
[WhiteElo "1500"]
[BlackElo "1500"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1
'''

async def start(width=1280, height=900):
    ensure_deps(); serve()
    pw = await async_playwright().start()
    br = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = await br.new_context(viewport={'width': width, 'height': height}, service_workers='block')
    await ctx.route('**/*', route)
    pg = await ctx.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    await pg.add_init_script("localStorage.setItem('wsc-tour-done','1')")
    await pg.goto(f'http://localhost:{PORT}/index.html?dev')
    await pg.wait_for_selector('body:not(.loading)', timeout=30000)
    return pw, br, pg, errors

async def load_games(pg, pgn=GAMES, user='me'):
    await pg.evaluate("""([pgn, user]) => { document.querySelectorAll('main > section').forEach(s => s.classList.add('hidden'));
      document.getElementById('upload').classList.remove('hidden');
      document.getElementById('paste').value = pgn; document.getElementById('upUser').value = user; }""", [pgn, user])
    await pg.click('#goUpload')
    await pg.wait_for_selector('#report:not(.hidden)', timeout=240000)
    await pg.evaluate("document.querySelectorAll('.tour-card,.tour,.tour-scrim').forEach(e=>e.remove())")

async def click_square(pg, sq, board='#board'):
    b = await pg.query_selector(board)
    await b.evaluate("e => e.scrollIntoView({block: 'center'})")
    bb = await b.bounding_box()
    flip = await pg.evaluate(f"!!document.querySelector('{board} .orientation-black, {board}.orientation-black') || !!document.querySelector('{board} cg-container')?.closest('.orientation-black')")
    f = 'abcdefgh'.index(sq[0]); r = int(sq[1]) - 1
    x = (7 - f if flip else f) + 0.5; y = (r if flip else 7 - r) + 0.5
    await pg.mouse.click(bb['x'] + x * bb['width'] / 8, bb['y'] + y * bb['height'] / 8)

async def move(pg, uci, board='#board'):
    await click_square(pg, uci[:2], board); await pg.wait_for_timeout(80); await click_square(pg, uci[2:4], board)
