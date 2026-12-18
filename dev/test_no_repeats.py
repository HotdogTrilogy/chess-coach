"""No repeats: 30 puzzles in a row (solving some, missing some, with the list rebuilt the way background analysis
does) never show the same puzzle twice within 20. Run: python3 dev/test_no_repeats.py [width]"""
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from harness import start, load_games, move, OUT

KEY = "(() => { const p = __cc.pz.list[__cc.pz.idx]; return p ? (p.ext ? 'lx:' + p.lid : p.fen + '|' + p.best) : null; })()"

async def main(w):
    pw, br, pg, errors = await start(w, 852 if w < 641 else 900)
    ok = True
    def check(name, cond, extra=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
    try:
        await load_games(pg)
        await pg.evaluate("document.querySelector('[data-t=puzzles]').click()"); await pg.wait_for_timeout(1500)
        keys = []
        for i in range(30):
            keys.append(await pg.evaluate(KEY))
            if i % 3 == 0:
                await pg.evaluate("document.getElementById('pzShow').click()")
            else:
                await pg.evaluate("async () => { const p = __cc.pz.list[__cc.pz.idx]; for (let i = 0; i < 60 && !p.verified; i++) await new Promise(r => setTimeout(r, 200)); }")
                await move(pg, await pg.evaluate("__cc.pz.list[__cc.pz.idx].best"))
            await pg.wait_for_function("__cc.pz.mode === 'review'", timeout=20000)
            if i in (8, 17): await pg.evaluate("__cc.rebuild()")  # background analysis finished
            await pg.evaluate("document.getElementById('pzNext').click()"); await pg.wait_for_timeout(900)
        reps = [(i, j) for i in range(len(keys)) for j in range(i + 1, min(len(keys), i + 21)) if keys[i] and keys[i] == keys[j]]
        check('no puzzle repeats within 20', not reps, reps[:5])
        check('30 puzzles shown', len([k for k in keys if k]) == 30, len(set(keys)))
        check('no page errors', not errors, errors[:3])
    finally:
        await br.close(); await pw.stop()
    print('ALL PASSED' if ok else 'SOME FAILED')

asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 1280))
