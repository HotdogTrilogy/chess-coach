"""Practice puzzles (Lichess puzzle database) mixed into Up next: show up 1 in 5 with few puzzles of your own,
tagged "Practice", count for the Daily 5 and the rating, "Puzzles from" sits second to bottom in the themes list,
turning off "Your games" gives practice puzzles only, and a missed one comes back under "Missed before".
Run: python3 dev/test_practice.py [width]"""
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from harness import start, load_games, move, OUT

CUR = "(() => { const p = __cc.pz.list[__cc.pz.idx]; return p && { ext: !!p.ext, lid: p.lid || null, best: p.best, rating: p.rating || null, idx: __cc.pz.idx, n: __cc.pz.list.length }; })()"

async def main(w):
    pw, br, pg, errors = await start(w, 852 if w < 641 else 900)
    ok = True
    def check(name, cond, extra=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
    async def nxt():
        await pg.evaluate("document.getElementById('pzNext').click()"); await pg.wait_for_timeout(1300)
    try:
        await load_games(pg)
        await pg.evaluate("document.querySelector('[data-t=puzzles]').click()"); await pg.wait_for_timeout(1500)
        # 1 in 5: within the first 6 puzzles one is a practice puzzle
        seen = []
        for i in range(7):
            c = await pg.evaluate(CUR); seen.append(c['ext'])
            if c['ext']: break
            await pg.evaluate("document.getElementById('pzShow').click()"); await pg.wait_for_timeout(1500)
            await nxt()
        check('a practice puzzle comes up within the first 6', any(seen), seen)
        c = await pg.evaluate(CUR)
        if c['ext']:
            fb = await pg.inner_text('#pzFeedback'); check('it is tagged Practice', 'Practice' in fb, fb[:70].replace('\n', ' '))
            meta = await pg.evaluate("document.getElementById('pzMeta').innerHTML"); check('details link to the Lichess puzzle', 'lichess.org/training/' in meta and 'Rated' in meta, '')
            d0 = await pg.evaluate("document.querySelector('.pz-daily').textContent")
            await move(pg, c['best']); await pg.wait_for_timeout(2000)
            fb = await pg.inner_text('#pzFeedback'); check('solving it works, no game sentence', '✓' in fb and 'In the game' not in fb, fb[:90].replace('\n', ' '))
            ex = await pg.evaluate("document.getElementById('pzExplain').textContent"); check('explanation shows the idea and line', 'The line' in ex, ex[:80])
            d1 = await pg.evaluate("document.querySelector('.pz-daily').textContent"); check('counts toward the Daily 5', d0 != d1, f"{d0} -> {d1}")
        # themes list: "Puzzles from" second to bottom (Missed before shows below once something's missed)
        await pg.evaluate("document.querySelector('#pzThemes summary').click()"); await pg.wait_for_timeout(400)
        order = await pg.evaluate("[...document.querySelectorAll('.pzthemes-panel .pzcheck, .pzthemes-panel .pztc-k')].map(e => e.textContent.trim().split('\\n')[0].trim())")
        print('   panel:', order)
        i_src = next((i for i, t in enumerate(order) if t.startswith('Puzzles from')), -1)
        check('"Puzzles from" section is there', i_src >= 0, '')
        check('...with Missed before below it', order[-1].startswith('Missed before') and i_src < len(order) - 1, order[-3:])
        # only practice puzzles
        await pg.evaluate("document.querySelector('input[data-src=own]').click()"); await pg.wait_for_timeout(2500)
        exts = []
        for i in range(3):
            exts.append((await pg.evaluate(CUR))['ext'])
            await pg.evaluate("document.getElementById('pzShow').click()"); await pg.wait_for_timeout(1300)
            missed_lid = (await pg.evaluate(CUR))['lid']
            await nxt()
        check('with Your games off, every puzzle is a practice one', all(exts), exts)
        # a missed practice puzzle is under Missed before
        await pg.evaluate("document.querySelector('#pzThemes').open = true"); await pg.wait_for_timeout(300)
        await pg.evaluate("[...document.querySelectorAll('#pzThemes label')].find(l => l.textContent.includes('Missed before')).querySelector('input').click()"); await pg.wait_for_timeout(1500)
        lids = await pg.evaluate("__cc.pz.list.map(p => p.lid || null)")
        check('missed practice puzzles come back under Missed before', missed_lid in lids and all(lids), lids[:5])
        await pg.evaluate("[...document.querySelectorAll('#pzThemes label')].find(l => l.textContent.includes('Missed before')).querySelector('input').click()"); await pg.wait_for_timeout(800)
        await pg.evaluate("document.querySelector('input[data-src=own]').click()"); await pg.wait_for_timeout(1500)
        await pg.screenshot(path=f'{OUT}/practice_{w}.png')
        check('no page errors', not errors, errors[:3])
    finally:
        await br.close(); await pw.stop()
    print('ALL PASSED' if ok else 'SOME FAILED')

asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 1280))
