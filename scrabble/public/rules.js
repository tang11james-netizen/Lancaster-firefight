// Board layout, tile values and move scoring. Used by the server (to judge moves) and by the page (to preview a score).
export const SIZE = 15, CENTRE = 112, RACK = 7, MAX_PLAYERS = 6, BONUS = 50;
// Playing quickly adds up to this percentage to the turn's points, shrinking steadily to nothing as the clock runs down.
export const SPEED_MAX = 15;
export const speedPercent = (msLeft, turnMs) => Math.round(SPEED_MAX * Math.min(1, Math.max(0, msLeft / turnMs)));
// letter: [how many in the bag, points]. 60 tiles in all; '?' is a blank.
export const TILES = {
  A: [5, 1], B: [1, 3], C: [1, 3], D: [2, 2], E: [7, 1], F: [1, 4], G: [2, 2], H: [1, 4], I: [5, 1], J: [1, 8], K: [1, 5], L: [2, 1], M: [1, 3], N: [4, 1],
  O: [4, 1], P: [1, 3], Q: [1, 10], R: [4, 1], S: [3, 1], T: [4, 1], U: [2, 1], V: [1, 4], W: [1, 4], X: [1, 8], Y: [1, 4], Z: [1, 10], '?': [2, 0],
};
// T = triple word, D = double word, t = triple letter, d = double letter
const LAYOUT = [
  'T..d...T...d..T', '.D...t...t...D.', '..D...d.d...D..', 'd..D...d...D..d', '....D.....D....', '.t...t...t...t.', '..d...d.d...d..', 'T..d...D...d..T',
  '..d...d.d...d..', '.t...t...t...t.', '....D.....D....', 'd..D...d...D..d', '..D...d.d...D..', '.D...t...t...D.', 'T..d...T...d..T',
].join('');
export const premium = i => LAYOUT[i];
export const points = tile => (tile.blank ? 0 : TILES[tile.l][1]);

// board: 225 squares, null or { l, blank }. placed: [{ i, l, blank }].
// Gives { error } or { words: [{ word, score, cells }], score, bonus }. Does not check the dictionary.
export function evaluate(board, placed) {
  if (!placed.length) return { error: 'Put some tiles on the board first.' };
  const at = new Map(placed.map(p => [p.i, p]));
  if (at.size !== placed.length || placed.some(p => board[p.i])) return { error: 'That square is already taken.' };
  const row = i => Math.floor(i / SIZE), col = i => i % SIZE, get = i => at.get(i) || board[i];
  const sameRow = placed.every(p => row(p.i) === row(placed[0].i)), sameCol = placed.every(p => col(p.i) === col(placed[0].i));
  if (!sameRow && !sameCol) return { error: 'Tiles must all go in one straight line.' };
  const step = (i, across, by) => {   // the next square along, or -1 at the edge
    if (across) { const c = col(i) + by; return c < 0 || c >= SIZE ? -1 : i + by; }
    const r = row(i) + by; return r < 0 || r >= SIZE ? -1 : i + by * SIZE;
  };
  const line = (i, across) => {   // every filled square in the unbroken run through i
    for (let p = step(i, across, -1); p >= 0 && get(p); p = step(i, across, -1)) i = p;
    const cells = []; for (; i >= 0 && get(i); i = step(i, across, 1)) cells.push(i);
    return cells;
  };
  const firstMove = board.every(s => !s);
  if (firstMove && !at.has(CENTRE)) return { error: 'The first word must cover the star in the middle.' };
  if (firstMove && placed.length < 2) return { error: 'The first word needs at least two letters.' };
  let across = sameRow;
  if (placed.length === 1) across = line(placed[0].i, true).length > 1;
  const main = line(placed[0].i, across);
  if (placed.some(p => !main.includes(p.i))) return { error: 'There is a gap between your tiles.' };
  const runs = [main, ...placed.map(p => line(p.i, !across))].filter(c => c.length > 1);
  if (!firstMove && !runs.some(cells => cells.some(i => board[i]))) return { error: 'Your word must join onto the tiles already there.' };
  const words = runs.map(cells => {
    let sum = 0, times = 1;
    for (const i of cells) {
      const p = at.has(i) ? premium(i) : '.';   // coloured squares only count on the turn they are covered
      sum += points(get(i)) * (p === 't' ? 3 : p === 'd' ? 2 : 1);
      times *= p === 'T' ? 3 : p === 'D' ? 2 : 1;
    }
    return { word: cells.map(i => get(i).l).join(''), score: sum * times, cells };
  });
  const bonus = placed.length === RACK ? BONUS : 0;
  return { words, bonus, score: words.reduce((a, w) => a + w.score, bonus) };
}
