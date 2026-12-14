"""After a puzzle you move both sides yourself (default "I move it"); with "Engine" picked, the engine answers your moves.
Run: python3 dev/test_playon.py [width]"""
import asyncio, sys
sys.path.insert(0, __import__('os').path.dirname(__file__))
from harness import start, load_games, move, OUT

ST = "(() => { const z = __cc.pz, p = z.list[z.idx]; return { mode: z.mode, view: z.view, len: z.line.length, base: z.base, color: p && p.color, turn: z.line[z.view].fen.split(' ')[1], fen: z.line[z.view].fen }; })()"
LEGAL = """async (fen) => { const { Chess } = await import('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js');
  const m = new Chess(fen).moves({ verbose: true }).find((x) => !x.promotion); return m ? m.from + m.to : null; }"""

async def main(w):
    pw, br, pg, errors = await start(w, 852 if w < 641 else 900)
    ok = True
    def check(name, cond, extra=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
    try:
        await load_games(pg)
        await pg.click('[data-t="puzzles"]'); await pg.wait_for_timeout(1500)
        n = await pg.evaluate("__cc.pz.list.length"); check('puzzles found', n > 0, n)
        await pg.click('#pzmShow' if w < 641 else '#pzShow'); await pg.wait_for_timeout(2500)
        s = await pg.evaluate(ST); check('in review after Answer', s['mode'] == 'review', s['mode'])
        for _ in range(40):  # step to the end with Forward, like on a phone
            if await pg.evaluate("__cc.pz.view < __cc.pz.line.length - 1"): await pg.click('#pzmFwd' if w < 641 else '#pzFwd'); await pg.wait_for_timeout(120)
        await pg.wait_for_timeout(2500)
        s = await pg.evaluate(ST)
        check('engine did not move on its own at the end', s['view'] == s['len'] - 1, f"view {s['view']} len {s['len']}")
        if s['turn'] != s['color']:
            u = await pg.evaluate(LEGAL, s['fen'])
            await move(pg, u); await pg.wait_for_timeout(2500)
            s2 = await pg.evaluate(ST)
            check("you can move the opponent's piece", s2['len'] == s['len'] + 1, f"{u}: {s['len']} -> {s2['len']}")
            check('no engine reply after moving their piece', s2['turn'] == s['color'], (await pg.inner_text('#pzFeedback'))[:60])
            s = s2
        u = await pg.evaluate(LEGAL, s['fen'])
        await move(pg, u); await pg.wait_for_timeout(3500)
        s3 = await pg.evaluate(ST)
        check('no engine reply after your own move either', s3['len'] == s['len'] + 1, f"{u}: {s['len']} -> {s3['len']}")
        u = await pg.evaluate(LEGAL, s3['fen'])
        await move(pg, u); await pg.wait_for_timeout(2500)
        s4 = await pg.evaluate(ST)
        check('and you move theirs again', s4['len'] == s3['len'] + 1, f"{u}: {s3['len']} -> {s4['len']}")
        # pick Engine: then it answers your moves
        await pg.evaluate("document.querySelector('#pzOpp [data-o=engine]').click()"); await pg.wait_for_timeout(500)
        s5 = await pg.evaluate(ST)
        if s5['turn'] != s5['color']:
            await move(pg, await pg.evaluate(LEGAL, s5['fen'])); await pg.wait_for_timeout(2500); s5 = await pg.evaluate(ST)
        u = await pg.evaluate(LEGAL, s5['fen'])
        await move(pg, u); await pg.wait_for_timeout(4000)
        s6 = await pg.evaluate(ST)
        check('with Engine picked, it answers your move', s6['len'] == s5['len'] + 2, f"{u}: {s5['len']} -> {s6['len']}")
        await pg.evaluate("document.querySelector('#pzOpp [data-o=both]').click()")
        await pg.screenshot(path=f'{OUT}/playon_{w}.png')
        check('no page errors', not errors, errors[:3])
    finally:
        await br.close(); await pw.stop()
    print('ALL PASSED' if ok else 'SOME FAILED')

asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 393))
