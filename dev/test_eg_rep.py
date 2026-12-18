"""Endgames and repertoire get the same treatment as puzzles: a failed endgame goes to the back on Next,
"Missed before" tags and buttons, stronger endgame moves named; repertoire lines you slip on come back at the end
of the session, other book moves aren't counted as misses. Run: python3 dev/test_eg_rep.py [width]"""
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from harness import start, load_games, move, GAMES, OUT

EXTRA = '''
[Event "Test"]
[White "me"]
[Black "opp"]
[Result "1/2-1/2"]
[Date "2026.12.03"]
[TimeControl "600"]
[SetUp "1"]
[FEN "8/5k2/8/3K4/3P4/8/8/8 w - - 0 50"]

50. Kc5 Ke6 51. Kd4 Kd6 52. Kc4 Kc6 53. Kd4 Kd6 1/2-1/2

[Event "Test"]
[White "me"]
[Black "opp2"]
[Result "1-0"]
[Date "2026.12.04"]
[TimeControl "600"]
[SetUp "1"]
[FEN "8/8/4k3/8/3K4/3P4/8/8 w - - 0 50"]

50. Ke4 Kd6 51. Kf5 Kd5 1/2-1/2

[Event "Test"]
[White "me"]
[Black "opp"]
[Result "1-0"]
[Date "2026.12.05"]
[TimeControl "600"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 1-0
'''

async def main(w):
    pw, br, pg, errors = await start(w, 852 if w < 641 else 900)
    ok = True
    def check(name, cond, extra=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
    try:
        await load_games(pg, GAMES + EXTRA)
        # games that start from a set-up position aren't read in, so add two slipped endgames to the report directly
        await pg.evaluate("""() => { const r = __cc.state.report; const mk = (fen, opp) => ({ fen, color: 'w', goal: 'win', evalText: '+5.0', wp: 90, opponent: opp, moveNo: 50, date: '2026.12.03', link: null, outcome: 'draw', tcls: 'rapid', tc: null, left: null, key: fen.split(' ').slice(0, 4).join(' ') + '|endgame' });
          r.endgamesAll = [mk('8/5k2/8/3K4/3P4/8/8/8 w - - 0 50', 'opp'), mk('8/8/4k3/8/3K4/3P4/8/8 w - - 0 50', 'opp2')]; }""")
        await pg.evaluate("__cc.refresh()")
        n = await pg.evaluate("(__cc.state.report.endgames || []).length"); check('endgames found', n >= 1, n)
        # ---- endgames: fail one, Next sends it to the back, then it's tagged and has its own button
        await pg.evaluate("document.querySelector('[data-t=endgames]').click()"); await pg.wait_for_timeout(600)
        await pg.evaluate("document.getElementById('egAll').click()"); await pg.wait_for_timeout(1500)
        first = await pg.evaluate("__cc.pz.list[__cc.pz.idx].fen")
        # throw it away: a king move that drops the opposition (try moves until the engine says it slipped)
        for _ in range(6):
            fen = await pg.evaluate("__cc.pz.line[__cc.pz.view].fen")
            u = await pg.evaluate("""async (fen) => { const { Chess } = await import('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js');
              const ms = new Chess(fen).moves({ verbose: true }); const back = ms.filter(m => m.piece === 'k' && (m.color === 'w' ? m.to[1] < m.from[1] : m.to[1] > m.from[1])); return (back[0] || ms[0]).from + (back[0] || ms[0]).to; }""", fen)
            await move(pg, u); await pg.wait_for_timeout(2500)
            if await pg.evaluate("__cc.pz.egOver"): break
        fb = await pg.inner_text('#pzFeedback'); print('   endgame:', fb[:100].replace('\n', ' '))
        failed = await pg.evaluate("__cc.pz.egOver && !__cc.pz.egDone")
        if failed and n > 1:
            await pg.evaluate("document.getElementById('pzNext').click()"); await pg.wait_for_timeout(1500)
            last = await pg.evaluate("__cc.pz.list[__cc.pz.list.length - 1].fen")
            check('failed endgame goes to the back on Next', last == first, '')
        await pg.evaluate("document.querySelector('[data-t=endgames]').click()"); await pg.wait_for_timeout(800)
        has = await pg.evaluate("!!document.getElementById('egMissed')")
        check('Endgames tab has a Missed before button', has == bool(failed), await pg.evaluate("document.getElementById('egMissed')?.textContent"))
        if has:
            await pg.evaluate("document.getElementById('egMissed').click()"); await pg.wait_for_timeout(1500)
            fb = await pg.inner_text('#pzFeedback')
            check('missed endgame opens with the tag', 'Missed before' in fb and await pg.evaluate("__cc.pz.list.length") >= 1, fb[:90].replace('\n', ' '))
        # ---- repertoire
        await pg.evaluate("document.querySelector('[data-t=openings]').click()"); await pg.wait_for_timeout(800)
        reps = await pg.evaluate("(__cc.state.reps || []).map(r => [r.color, r.cards.size, r.lines.length])"); check('repertoire built', reps, reps)
        # mark the first White card as missed before, as if a past session went wrong
        info = await pg.evaluate("""async () => { const rep = __cc.state.reps.find(r => r.color === 'w'); const app = [...document.scripts].map(s => s.src).find(s => s.includes('app.js')).replace(/^.*app\\.js/, '');
          const prog = await import('./js/pzprogress.js' + app); const card = [...rep.cards.values()][0];
          prog.recordRep(card.ref, 'seen'); prog.recordRep(card.ref, false); return { san: card.san, missed: prog.repMissed(card.ref) }; }""")
        check('a move can be marked missed', info['missed'], info)
        await pg.evaluate("document.querySelector('[data-t=overview]').click()"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('[data-t=openings]').click()"); await pg.wait_for_timeout(800)
        btn = await pg.evaluate("document.querySelector('[data-rep-missed=w]')?.textContent")
        check('repertoire has a Missed before button', btn and 'Missed before' in btn, btn)
        await pg.evaluate("document.querySelector('[data-rep-missed=w]').click()"); await pg.wait_for_timeout(1800)
        msg = await pg.inner_text('#rpMsg'); check('missed move is tagged in the trainer', 'Missed before' in msg, msg[:80])
        count0 = await pg.inner_text('#rpCount')
        # play a book move that isn't the repertoire move (1.d4 when the repertoire says e4)
        alt = 'd2d4' if info['san'] != 'd4' else 'c2c4'
        await move(pg, alt, '#rpBoard'); await pg.wait_for_timeout(600)
        msg = await pg.inner_text('#rpMsg'); check('another book move is not a miss', 'good move too' in msg, msg[:100])
        # now a plain wrong move: counts as a miss
        await move(pg, 'g2g4', '#rpBoard'); await pg.wait_for_timeout(600)
        msg = await pg.inner_text('#rpMsg'); check('a non-book move is a miss', 'repertoire move here is' in msg and 'good move too' not in msg, msg[:80])
        total = await pg.evaluate("document.getElementById('rpCount').textContent")
        # finish the line: Show move, then play it, until the line ends
        for _ in range(30):
            if 'comes back at the end' in await pg.inner_text('#rpMsg') or 'session' in await pg.inner_text('#rpMsg'): break
            if not await pg.evaluate("__rp.fen.split(' ')[1] === 'w'"): await pg.wait_for_timeout(700); continue
            await pg.evaluate("document.getElementById('rpHint').click()"); await pg.wait_for_timeout(200)
            san = await pg.evaluate("document.querySelector('#rpMsg b')?.textContent")
            u = await pg.evaluate("""async (san) => { const { Chess } = await import('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js');
              const m = new Chess(__rp.fen).move(san); return m.from + m.to; }""", san)
            await move(pg, u, '#rpBoard'); await pg.wait_for_timeout(900)
        end = await pg.inner_text('#rpMsg'); cnt = await pg.inner_text('#rpCount')
        check('slipped line comes back at the end of the session', 'comes back at the end' in end, f"{end[:70]} | {cnt}")
        await pg.screenshot(path=f'{OUT}/eg_rep_{w}.png')
        check('no page errors', not errors, errors[:3])
    finally:
        await br.close(); await pw.stop()
    print('ALL PASSED' if ok else 'SOME FAILED')

asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 1280))
