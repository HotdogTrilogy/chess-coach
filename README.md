# Chess Weak-Spot Coach

Type a Chess.com or Lichess username and the app pulls your recent games, analyzes them with Stockfish in your browser, and shows your recurring mistakes, opening slips, and puzzles built from your own positions.

## Put it online (GitHub Pages)
1. Create a new public repository on github.com (e.g. `chess-coach`).
2. Upload everything in this folder (keep the `engine`, `js` and `lib` folders).
3. Repository → Settings → Pages → Source: "Deploy from a branch", branch `main`, folder `/ (root)` → Save.
4. After a minute, your app is live at `https://<your-username>.github.io/chess-coach/`.

Stockfish (GPLv3), chessground (GPLv3) and chess.js (BSD) are used under their licenses.
