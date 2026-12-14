// Right-click marks and arrows, drawn by the app (not chessground):
// - right-click a square: highlight it (again to clear); right-click-drag: an arrow, shown when you let go
// - knight-move arrows bend into an L
// - Shift / Alt / Ctrl (⌘ on a Mac) pick the other colors from the board settings
// - engine / game arrows ("auto") use the same look
import { getPrefs, onPrefsChange } from './board.js?v=20261214125703';

const NS = 'http://www.w3.org/2000/svg';
export const ANNOT_KEYS = ['normal', 'shift', 'alt', 'ctrl'];
const AUTO_COLORS = { green: '#2f9e5b', red: '#d0453a', blue: '#3b78d1', yellow: '#e5a42b' };

export class Annotator {
  constructor(wrap, board, getOrientation, onMarks) {
    this.wrap = wrap; this.board = board; this.orient = getOrientation; this.onMarks = onMarks;
    this.arrows = []; this.marks = new Map(); this.auto = []; this.start = null;
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('viewBox', '0 0 8 8');
    this.svg.setAttribute('class', 'annot');
    this.svg.setAttribute('aria-hidden', 'true');
    wrap.appendChild(this.svg);
    board.addEventListener('contextmenu', (e) => e.preventDefault());
    board.addEventListener('mousedown', (e) => this.down(e), true);
    window.addEventListener('mouseup', (e) => this.up(e));
    onPrefsChange(() => this.render());
  }
  sqAt(e) {
    const r = this.board.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    const white = this.orient() !== 'black';
    return 'abcdefgh'[white ? x : 7 - x] + (white ? 8 - y : y + 1);
  }
  down(e) {
    if (e.button === 2) {
      e.preventDefault(); e.stopPropagation();
      const key = e.shiftKey ? 'shift' : e.altKey ? 'alt' : (e.ctrlKey || e.metaKey) ? 'ctrl' : 'normal';
      this.start = { sq: this.sqAt(e), key };
    } else if (e.button === 0 && (this.arrows.length || this.marks.size)) this.clear();
  }
  up(e) {
    if (e.button !== 2 || !this.start) return;
    const { sq, key } = this.start; this.start = null;
    const end = this.sqAt(e);
    if (!sq || !end) return;
    if (sq === end) {
      if (this.marks.get(sq) === key) this.marks.delete(sq); else this.marks.set(sq, key);
      this.onMarks(this.marks);
    } else {
      const i = this.arrows.findIndex((a) => a.orig === sq && a.dest === end);
      if (i >= 0 && this.arrows[i].key === key) this.arrows.splice(i, 1);
      else if (i >= 0) this.arrows[i].key = key;
      else this.arrows.push({ orig: sq, dest: end, key });
    }
    this.render();
  }
  clear() { this.arrows = []; this.marks = new Map(); this.onMarks(this.marks); this.render(); }
  setAuto(list) { this.auto = list || []; this.render(); }
  center(sq) {
    const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1, white = this.orient() !== 'black';
    return { x: (white ? f : 7 - f) + 0.5, y: (white ? 7 - r : r) + 0.5 };
  }
  arrowEls(a, color) {
    const o = this.center(a.orig), d = this.center(a.dest);
    const dx = d.x - o.x, dy = d.y - o.y;
    const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
    // knight arrows: along the long leg first, then turn
    const pts = knight ? [o, Math.abs(dy) === 2 ? { x: o.x, y: d.y } : { x: d.x, y: o.y }, d] : [o, d];
    const a1 = pts[pts.length - 2], a2 = pts[pts.length - 1];
    const len = Math.hypot(a2.x - a1.x, a2.y - a1.y), ux = (a2.x - a1.x) / len, uy = (a2.y - a1.y) / len;
    const head = 0.4, half = 0.27, tip = { x: a2.x + ux * 0.08, y: a2.y + uy * 0.08 };
    const baseC = { x: tip.x - ux * head, y: tip.y - uy * head };
    const shaft = pts.slice(0, -1).concat([{ x: baseC.x + ux * 0.02, y: baseC.y + uy * 0.02 }]);
    // start a little off the square's center so the piece stays visible
    const s0 = pts[0], s1 = pts[1], sl = Math.hypot(s1.x - s0.x, s1.y - s0.y);
    shaft[0] = { x: s0.x + (s1.x - s0.x) / sl * 0.22, y: s0.y + (s1.y - s0.y) / sl * 0.22 };
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'annot-arrow');
    if (a.opacity) g.setAttribute('opacity', String(a.opacity));
    const line = document.createElementNS(NS, 'polyline');
    line.setAttribute('points', shaft.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' '));
    line.setAttribute('fill', 'none'); line.setAttribute('stroke', color); line.setAttribute('stroke-width', '0.15');
    line.setAttribute('stroke-linecap', 'round'); line.setAttribute('stroke-linejoin', 'round');
    const px = -uy, py = ux;
    const poly = document.createElementNS(NS, 'polygon');
    poly.setAttribute('points', [tip, { x: baseC.x + px * half, y: baseC.y + py * half }, { x: baseC.x - px * half, y: baseC.y - py * half }].map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' '));
    poly.setAttribute('fill', color); poly.setAttribute('stroke', color); poly.setAttribute('stroke-width', '0.07'); poly.setAttribute('stroke-linejoin', 'round');
    g.appendChild(line); g.appendChild(poly);
    return g;
  }
  render() {
    const colors = (getPrefs().annot) || {};
    this.svg.innerHTML = '';
    for (const a of this.auto) this.svg.appendChild(this.arrowEls(a, AUTO_COLORS[a.brush] || AUTO_COLORS.green));
    for (const a of this.arrows) this.svg.appendChild(this.arrowEls(a, colors[a.key] || '#3f9b4a'));
  }
}
