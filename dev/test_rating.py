"""Puzzle rating: starts near your game rating, goes up on a solve and down on a miss (first tries only),
new puzzles come near your level, and the rating shows beside the Daily 5 dots. Run: python3 dev/test_rating.py [width]"""
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from harness import start, load_games, move, OUT

RATING = """(async () => { const v = [...document.scripts].map(s => s.src).find(s => s.includes('app.js')).replace(/^.*app\\.js/, '');
  const m = await import('./js/prating.js' + v); return m.getRating(); })()"""

async def main(w):
    pw, br, pg, errors = await start(w, 852 if w < 641 else 900)
    ok = True
    def check(name, cond, extra=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
    phone = w < 641
    sel = '.pzm-title .pz-daily .pz-rating' if phone else '#pzDaily .pz-rating'
    try:
        await load_games(pg)
        await pg.evaluate("document.querySelector('[data-t=puzzles]').click()"); await pg.wait_for_timeout(1000)
        r0 = await pg.evaluate(RATING)
        check('rating starts near game rating (1500 games -> about 1650)', 1600 <= r0['r'] <= 1700 and r0['n'] == 0, r0)
        chip = await pg.inner_text(sel); check('rating shows on the puzzle screen', str(r0['r']) in chip, chip)
        # new puzzles are ordered by closeness to the target level
        d = await pg.evaluate("""(async () => { const v = [...document.scripts].map(s => s.src).find(s => s.includes('app.js')).replace(/^.*app\\.js/, '');
            const m = await import('./js/prating.js' + v); const t = m.targetLevel(); return { t, elos: __cc.pz.list.map(p => p.elo) }; })()""")
        print('   target', d['t'], 'puzzles', len(d['elos']))
        # solve the first one with its answer
        await pg.evaluate("async () => { const p = __cc.pz.list[__cc.pz.idx]; for (let i = 0; i < 100 && !p.verified; i++) await new Promise(r => setTimeout(r, 200)); }")
        best = await pg.evaluate("__cc.pz.list[__cc.pz.idx].best")
        await move(pg, best); await pg.wait_for_timeout(1500)
        r1 = await pg.evaluate(RATING); flash = await pg.inner_text(sel)
        check('solving raises the rating, by 25 at most', 0 < r1['r'] - r0['r'] <= 25 and r1['n'] == 1, f"{r0['r']} -> {r1['r']}, chip shows {flash}")
        check('the change flashes in the chip', flash.startswith('+'), flash)
        # a hint, then the answer: no rating change at all
        await pg.evaluate("document.getElementById('pzNext').click()"); await pg.wait_for_timeout(1500)
        await pg.evaluate("document.getElementById('pzHint').click()"); await pg.wait_for_timeout(2500)
        hb = await pg.evaluate("__cc.pz.list[__cc.pz.idx].best")
        await move(pg, hb); await pg.wait_for_timeout(1800)
        rh = await pg.evaluate(RATING)
        check('a hint means no rating change', rh['r'] == r1['r'] and rh['n'] == r1['n'], f"{r1['r']} -> {rh['r']}, n {r1['n']} -> {rh['n']}")
        # miss the next with Answer
        await pg.evaluate("document.getElementById('pzNext').click()"); await pg.wait_for_timeout(1500)
        missed_key = await pg.evaluate("__cc.pz.list[__cc.pz.idx].fen")
        await pg.evaluate("document.getElementById('pzShow').click()"); await pg.wait_for_timeout(2500)
        r2 = await pg.evaluate(RATING)
        check('missing lowers the rating, by 25 at most', 0 < r1['r'] - r2['r'] <= 25 and r2['n'] == 2, f"{r1['r']} -> {r2['r']}")
        # replay the missed one later: no rating change
        for _ in range(5):
            await pg.evaluate("document.getElementById('pzNext').click()"); await pg.wait_for_timeout(1200)
            if await pg.evaluate("__cc.pz.list[__cc.pz.idx].fen") == missed_key: break
            await pg.evaluate("document.getElementById('pzShow').click()"); await pg.wait_for_timeout(1500)
        r3a = await pg.evaluate(RATING)
        if await pg.evaluate("__cc.pz.list[__cc.pz.idx].fen") == missed_key:
            best = await pg.evaluate("__cc.pz.list[__cc.pz.idx].best")
            await move(pg, best); await pg.wait_for_timeout(1500)
            r3 = await pg.evaluate(RATING)
            check('replaying a missed puzzle does not change the rating', r3['n'] == r3a['n'] and r3['r'] == r3a['r'], f"n {r3a['n']} -> {r3['n']}")
        await pg.wait_for_timeout(2800)
        chip = await pg.inner_text(sel); check('chip goes back to the rating', '+' not in chip and '-' not in chip, chip)
        # survives a reload
        await pg.reload(); await pg.wait_for_selector('body:not(.loading)'); await pg.wait_for_timeout(800)
        r4 = await pg.evaluate(RATING); check('rating is saved', r4['n'] == (await pg.evaluate(RATING))['n'] and r4['n'] >= 2, r4)
        await pg.screenshot(path=f'{OUT}/rating_{w}.png')
        check('no page errors', not errors, errors[:3])
    finally:
        await br.close(); await pw.stop()
    print('ALL PASSED' if ok else 'SOME FAILED')

asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 1280))
