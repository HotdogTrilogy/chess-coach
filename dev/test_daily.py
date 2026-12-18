"""Daily 5: no separate list; the first five puzzles finished from Up next count (dots on Overview and the puzzle screen).
Run: python3 dev/test_daily.py [width]"""
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from harness import start, load_games, OUT

async def main(w):
    pw, br, pg, errors = await start(w, 852 if w < 641 else 900)
    ok = True
    def check(name, cond, extra=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
    phone = w < 641
    try:
        await pg.evaluate("localStorage.removeItem('wsc-daily')")
        await load_games(pg)
        card = await pg.inner_text('#dailyCard'); check('Overview card shows Daily 5', 'Daily 5' in card, card[:80].replace('\n', ' '))
        await pg.click('#dailyGo'); await pg.wait_for_timeout(1200)
        q = await pg.evaluate("__cc.pz.queue"); check('Start opens Up next', q == 'next', q)
        tabs = await pg.evaluate("[...document.querySelectorAll('#pzQueue button')].map(b => b.dataset.q)")
        check('no separate Daily 5 list', 'daily' not in tabs, tabs)
        sel = '.pzm-title .pz-daily' if phone else '#pzDaily'
        t0 = await pg.inner_text(sel); check('puzzle screen shows todays count', '0/5' in t0, t0)
        n = await pg.evaluate("__cc.pz.list.length")
        for i in range(min(n, 3)):
            await pg.evaluate("document.getElementById('pzShow').click()"); await pg.wait_for_timeout(1500)
            await pg.evaluate("document.getElementById('pzNext').click()"); await pg.wait_for_timeout(1200)
        t1 = await pg.inner_text(sel); exp = f"{min(n, 3)}/5"
        check('finished Up next puzzles count', exp in t1, t1)
        # a puzzle done from Review doesn't count
        await pg.evaluate("document.querySelector('#pzQueue [data-q=review]').click()"); await pg.wait_for_timeout(800)
        if await pg.evaluate("__cc.pz.list.length && __cc.pz.mode === 'solve'"):
            await pg.evaluate("document.getElementById('pzShow').click()"); await pg.wait_for_timeout(1500)
        t2 = await pg.inner_text(sel); check('Review puzzles do not count', exp in t2, t2)
        # the first five complete the day and start a streak
        d = await pg.evaluate("""async () => { const m = await import('./js/daily.js' + [...document.scripts].map(s => s.src).find(s => s.includes('app.js')).replace(/^.*app\\.js/, ''));
          ['a','b','c','d','e','f'].forEach(k => m.markDone('test-' + k)); return m.getDaily(); }""")
        check('five makes the day done with a streak', d['finishedToday'] and d['n'] == 5 and d['streak'] >= 1, {k: d[k] for k in ('n', 'streak', 'finishedToday')})
        await pg.wait_for_timeout(300)
        await pg.screenshot(path=f'{OUT}/daily_{w}.png')
        await pg.evaluate("document.querySelector('[data-t=overview]').click()"); await pg.wait_for_timeout(500)
        card = await pg.inner_text('#dailyCard'); check('Overview says done', 'Done for today' in card, card[:90].replace('\n', ' '))
        check('no page errors', not errors, errors[:3])
    finally:
        await br.close(); await pw.stop()
    print('ALL PASSED' if ok else 'SOME FAILED')

asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 1280))
