"""Failed endgame on a phone: "Try again" shows in the bottom toolbar (in place of Hint) and starts the position over,
for a slip and for running out of time. Run: python3 dev/test_eg_retry.py"""
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from harness import start, load_games, move, OUT

async def main(w):
    pw, br, pg, errors = await start(w, 852 if w < 641 else 900)
    ok = True
    def check(name, cond, extra=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
    vis = "(id) => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden') && e.offsetParent !== null; }"
    try:
        await load_games(pg)
        await pg.evaluate("""() => { const r = __cc.state.report; const mk = (fen, o) => ({ fen, color: 'w', goal: 'win', evalText: '+5.0', wp: 90, opponent: o, moveNo: 50, date: '2026.12.03', link: null, outcome: 'draw', tcls: 'rapid', tc: null, left: null, key: fen.split(' ').slice(0, 4).join(' ') + '|endgame' });
          r.endgamesAll = [mk('8/5k2/8/3K4/3P4/8/8/8 w - - 0 50', 'a')]; __cc.refresh(); }""")
        await pg.evaluate("document.querySelector('[data-t=endgames]').click()"); await pg.wait_for_timeout(400)
        await pg.evaluate("document.getElementById('egAll').click()"); await pg.wait_for_timeout(2500)
        check('no Try again before anything happens', not await pg.evaluate(vis, 'pzmRetry'), '')
        # slip it
        await move(pg, 'd5e5'); await pg.wait_for_timeout(4000)
        check('slip: Try again shows in the toolbar', await pg.evaluate(vis, 'pzmRetry'), '')
        check('...in place of Hint', not await pg.evaluate(vis, 'pzmHint'), '')
        await pg.screenshot(path=f'{OUT}/eg_retry_{w}.png')
        await pg.click('#pzmRetry'); await pg.wait_for_timeout(2000)
        st = await pg.evaluate("({ len: __cc.pz.line.length, over: !!__cc.pz.egOver })")
        check('Try again starts the position over', st['len'] == 1 and not st['over'], st)
        check('...and Hint is back', await pg.evaluate(vis, 'pzmHint') and not await pg.evaluate(vis, 'pzmRetry'), '')
        # out of time: 1 minute clock, wind it to zero
        await pg.evaluate("document.querySelector('#egClockSeg [data-s=\"1+0\"]').click()"); await pg.wait_for_timeout(800)
        await pg.evaluate("() => { const c = __cc.pz.egClock; if (c) { c.left = 300; c.base = 300; } }")
        await pg.wait_for_timeout(2500)
        flagged = await pg.evaluate("!!(__cc.pz.egClock && __cc.pz.egClock.flagged)")
        print('   clock:', await pg.evaluate("JSON.stringify(__cc.pz.egClock)"))
        check('out of time: Try again shows in the toolbar', flagged and await pg.evaluate(vis, 'pzmRetry'), flagged)
        check('no page errors', not errors, errors[:3])
    finally:
        await br.close(); await pw.stop()
    print('ALL PASSED' if ok else 'SOME FAILED')

asyncio.run(main(393))  # phone only: on desktop Try again sits in the message box
