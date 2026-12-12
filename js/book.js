// Opening book: named openings from lichess-org/chess-openings (CC0), loaded on first use.
// Each position key (FEN without move counters) maps to [eco, name, book continuations in SAN].
let data = null, loading = null;
const listeners = new Set();
const key = (fen) => fen.split(' ').slice(0, 4).join(' ');

export function loadBook() {
  if (data) return Promise.resolve(data);
  if (!loading) {
    loading = fetch(new URL('../book.json', import.meta.url)).then((r) => (r.ok ? r.json() : null)).then((d) => {
      data = d; if (!d) loading = null;
      if (d) listeners.forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
      return d;
    }).catch(() => { loading = null; return null; });
  }
  return loading;
}
export const bookReady = () => !!data;
export function onBookReady(f) { listeners.add(f); }

// Book info for one position, or null if it isn't in the book
export function bookAt(fen) {
  if (!data) return null;
  const e = data[key(fen)];
  return e ? { eco: e[0], name: e[1], moves: e[2] } : null;
}

// Walk a line of positions (oldest first, ending at index `upto`):
// the opening name in force there, how far the line stays in book, and whether `upto` itself is in book.
export function bookInfo(fens, upto = fens.length - 1) {
  if (!data || !fens.length || !data[key(fens[0])]) return null;
  let named = null, lastIn = 0;
  for (let i = 0; i < fens.length; i++) {
    const e = data[key(fens[i])];
    if (!e) break;
    lastIn = i;
    if (e[1] && i <= upto) named = { eco: e[0], name: e[1] };
  }
  const here = upto <= lastIn ? bookAt(fens[upto]) : null;
  return { opening: named, lastIn, inBook: !!here, moves: here ? here.moves : [] };
}
