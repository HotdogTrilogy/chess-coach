"""Endgame level: the engine starts easy ("Casual strength"), a slipped endgame eases it off, a converted one
steps it up, the level shows in the endgame tools and on the Endgames tab, and lower levels still reply.
Run: python3 dev/test_eg_level.py [width]"""
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from harness import start, load_games, move, OUT

MOD = "[...document.scripts].map(s => s.src).find(s => s.includes('app.js')).replace(/^.*app\\.js/, '')"

async def main(w):
    pw, br, pg, errors = await start(w, 852 if w < 641 else 900)
    ok = True
    def check(name, cond, extra=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
    try:
        await load_games(pg)
        await pg.evaluate("""() => { const r = __cc.state.report; const mk = (fen, o) => ({ fen, color: 'w', goal: 'win', evalText: '+5.0', wp: 90, opponent: o, moveNo: 50, date: '2026.12.03', link: null, outcome: 'draw', tcls: 'rapid', tc: null, left: null, key: fen.split(' ').slice(0, 4).join(' ') + '|endgame' });
          r.endgamesAll = [mk('8/5k2/8/3K4/3P4/8/8/8 w - - 0 50', 'a'), mk('8/8/4k3/8/3K4/3P4/8/8 w - - 0 50', 'b')]; __cc.refresh(); }""")
        await pg.evaluate("document.querySelector('[data-t=endgames]').click()"); await pg.wait_for_timeout(500)
        card = await pg.inner_text('#t-endgames'); check('Endgames tab shows the engine level', 'Casual strength' in card, '')
        await pg.evaluate("document.getElementById('egAll').click()"); await pg.wait_for_timeout(2500)
        tools = await pg.inner_text('#egTools'); check('starts at Casual strength', 'Casual strength' in tools, tools[:40].replace('\n', ' '))
        # a holding move: the engine still answers at a low level
        n0 = await pg.evaluate("__cc.pz.line.length")
        await move(pg, 'd5c5'); await pg.wait_for_timeout(4000)
        n1 = await pg.evaluate("__cc.pz.line.length"); fb = await pg.inner_text('#pzFeedback')
        check('engine replies at a low level', n1 == n0 + 2 or 'Still' in fb, f"{n0} -> {n1} | {fb[:60]}")
        # slip it: level goes down
        await pg.evaluate("document.getElementById('egRetry') ? document.getElementById('egRetry').click() : null"); await pg.wait_for_timeout(300)
        await pg.evaluate("__cc.pz.egKeepRecord = true"); await pg.evaluate("document.querySelector('[data-t=endgames]').click()"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.getElementById('egAll').click()"); await pg.wait_for_timeout(2500)
        await move(pg, 'd5e5'); await pg.wait_for_timeout(4000)
        fb = await pg.inner_text('#pzFeedback')
        check('a slip eases the engine off', 'Engine eases off' in fb and 'Beginner' in fb, fb[:120].replace('\n', ' '))
        tools = await pg.inner_text('#egTools'); check('tools show the new level', 'Beginner strength' in tools, tools[:30])
        # converting steps it up (same rule from the other side)
        r = await pg.evaluate("async () => { const m = await import('./js/prating.js' + " + MOD + "); const a = m.egResult(true), b = m.egResult(true); return [a, b, m.egLevel()]; }")
        check('converting steps the level up', r[2] == 3 and r[0]['to'] == 2, r)
        # Full Stockfish at the top, never below Beginner
        r = await pg.evaluate("async () => { const m = await import('./js/prating.js' + " + MOD + "); for (let i = 0; i < 10; i++) m.egResult(true); const top = m.egLevel(); for (let i = 0; i < 10; i++) m.egResult(false); return [top, m.egLevel()]; }")
        check('levels run from Beginner to Full Stockfish', r == [7, 1], r)
        await pg.screenshot(path=f'{OUT}/eg_level_{w}.png')
        check('no page errors', not errors, errors[:3])
    finally:
        await br.close(); await pw.stop()
    print('ALL PASSED' if ok else 'SOME FAILED')

asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 1280))
