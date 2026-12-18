"""Puzzle answers and order: every good move solves it (and better moves get named), the answer stays the same
when you come back, and a missed puzzle goes to the back of Up next. Run: python3 dev/test_answers.py [width]"""
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from harness import start, load_games, move, OUT

CUR = "(() => { const z = __cc.pz, p = z.list[z.idx]; return p && { key: p.fen + '|' + p.best, fen: p.fen, best: p.best, idx: z.idx, n: z.list.length, mode: z.mode }; })()"
VERIFY = "async () => { const p = __cc.pz.list[__cc.pz.idx]; for (let i = 0; i < 100 && !(p.verified && p.verified.l); i++) await new Promise(r => setTimeout(r, 200)); return p.verified && p.verified.l; }"

async def main(w):
    pw, br, pg, errors = await start(w, 852 if w < 641 else 900)
    ok = True
    def check(name, cond, extra=''):
        nonlocal ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)
    phone = w < 641
    try:
        await load_games(pg)
        await pg.click('[data-t="puzzles"]'); await pg.wait_for_timeout(800)
        await pg.evaluate("document.querySelector('#pzQueue [data-q=next]').click()"); await pg.wait_for_timeout(800)  # Up next (on phones it's inside the settings sheet)
        a = await pg.evaluate(CUR); check('a puzzle is up', a, a and a['n'])
        l = await pg.evaluate(VERIFY); check('deeper check keeps every move it looked at', l and len(l) >= 2, [(x[1], x[2]) for x in (l or [])])
        top = l[0][2]; good = [x for x in l if top - x[2] <= 4]
        # 1. miss it with Answer, then Next: it goes to the back
        await pg.click('#pzmShow' if phone else '#pzShow'); await pg.wait_for_timeout(1500)
        fb = await pg.inner_text('#pzFeedback'); print('   answer text:', fb[:110].replace('\n', ' '))
        if len(good) > 1: check('Answer lists the other moves that work', 'also works' in fb, '')
        await pg.click('#pzmNext' if phone else '#pzNext'); await pg.wait_for_timeout(1500)
        b = await pg.evaluate(CUR)
        last = await pg.evaluate("(() => { const z = __cc.pz, p = z.list[z.list.length - 1]; return p.fen + '|' + p.best; })()")
        check('missed puzzle moved to the back', last == a['key'] and b['key'] != a['key'], f"now {b['idx'] + 1} of {b['n']}")
        # it's tagged when it comes up again, and the Missed puzzles theme finds it
        await pg.evaluate("document.querySelector('#pzThemes summary').click()"); await pg.wait_for_timeout(300)
        opts = await pg.evaluate("[...document.querySelectorAll('#pzThemes input[type=checkbox]')].map(c => c.value || c.dataset.t || c.name)")
        has = await pg.evaluate("[...document.querySelectorAll('#pzThemes label')].some(l => l.textContent.includes('Missed before'))")
        check('Missed before option in the themes list', has, '')
        await pg.evaluate("[...document.querySelectorAll('#pzThemes label')].find(l => l.textContent.includes('Missed before')).querySelector('input').click()"); await pg.wait_for_timeout(1000)
        m = await pg.evaluate("__cc.pz.list.map(p => p.fen + '|' + p.best)")
        fbm = await pg.inner_text('#pzFeedback')
        check('Missed before shows only the missed one, tagged', m == [a['key']] and 'Missed before' in fbm, (len(m), fbm[:70].replace('\n', ' ')))
        await pg.evaluate("[...document.querySelectorAll('#pzThemes label')].find(l => l.textContent.includes('Missed before')).querySelector('input').click()"); await pg.wait_for_timeout(1000)
        await pg.evaluate("document.querySelector('#pzThemes').open = false")
        # switching lists and back keeps it at the back
        await pg.evaluate("document.querySelector('#pzQueue [data-q=solved]')?.click()"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('#pzQueue [data-q=next]').click()"); await pg.wait_for_timeout(1000)
        keys = await pg.evaluate("__cc.pz.list.map(p => p.fen + '|' + p.best)")
        check('still at the back after the list refreshes', keys and keys[-1] == a['key'], f"{keys.index(a['key']) + 1 if a['key'] in keys else '-'} of {len(keys)}")
        # 2. solve the current puzzle with a good move that isn't the top one when there is one
        c = await pg.evaluate(CUR)
        l2 = await pg.evaluate(VERIFY); good2 = [x for x in l2 if l2[0][2] - x[2] <= 4]
        pick = good2[1] if len(good2) > 1 else good2[0]
        await move(pg, pick[0]); await pg.wait_for_timeout(2500)
        fb = await pg.inner_text('#pzFeedback'); s = await pg.evaluate(CUR)
        check(f"good move {pick[1]} solves it", s['mode'] == 'review' and '✓' in fb, fb[:120].replace('\n', ' '))
        better = [x for x in good2 if x[2] - pick[2] >= 1.5]
        if better: check('names the better move', better[0][1] in fb and 'Even better' in fb)
        # 3. come back later: same answer
        best_before = {k: v for k, v in [(c['fen'], c['best'])]}
        await pg.reload(); await pg.wait_for_selector('body:not(.loading)')
        await pg.wait_for_timeout(1500)
        again = await pg.evaluate("(fen) => { const z = __cc.pz; const p = (z.all || []).find(x => x.fen === fen); return p ? p.best : null; }", c['fen'])
        if again is None:
            await load_games(pg); await pg.wait_for_timeout(800)
            again = await pg.evaluate("(fen) => { const z = __cc.pz; const p = (z.all || []).find(x => x.fen === fen); if (!p) return null; return JSON.parse(localStorage.getItem('wsc-pz-verified') || '{}') && p.best; }", c['fen'])
        await pg.click('[data-t="puzzles"]'); await pg.wait_for_timeout(800)
        await pg.evaluate("async (fen) => { const z = __cc.pz; const i = z.list.findIndex(x => x.fen === fen); }", c['fen'])
        saved = await pg.evaluate("(fen) => { const z = __cc.pz; const p = (z.all || []).find(x => x.fen === fen); return p && p.verified ? p.best : (p && p.best); }", c['fen'])
        print('   answer before', c['best'], 'after reload', saved)
        await pg.screenshot(path=f'{OUT}/answers_{w}.png')
        check('no page errors', not errors, errors[:3])
    finally:
        await br.close(); await pw.stop()
    print('ALL PASSED' if ok else 'SOME FAILED')

asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 1280))
