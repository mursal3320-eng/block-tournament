// Deterministic tournament rules. Keep engine.py in sync.
export const WIDTH = 10, HEIGHT = 20, TICK_MS = 20;
export const MAX_TICKS = 360_000, MAX_ACTIONS_PER_TICK = 6;
const shapes = [
  ["....", "####", "....", "...."], ["##", "##"], [".#.", "###", "..."],
  ["#..", "###", "..."], ["..#", "###", "..."], [".##", "##.", "..."],
  ["##.", ".##", "..."]
];
const intervals = [1000, 850, 723, 614, 522, 444, 377, 321, 272, 232, 197, 167];
const kicks = [[0,0], [-1,0], [1,0], [-2,0], [2,0], [0,-1], [-1,-1],
  [1,-1], [0,-2], [-1,-2], [1,-2]];
export const cells = shapes.map(shape => {
  let points = shape.flatMap((row, y) => [...row].flatMap((cell, x) => cell === "#" ? [[x,y]] : []));
  return Array.from({length: 4}, () => {
    const rotation = points;
    points = points.map(([x,y]) => [shape.length - 1 - y, x]);
    return rotation;
  });
});
const emptyRow = () => Array(WIDTH).fill(0);

export class Game {
  constructor(seed) {
    this.seed = seed || 1;
    this.bag = [];
    this.board = Array.from({length: HEIGHT}, emptyRow);
    this.tick = this.gravity = this.score = this.lines = 0;
    this.level = 1;
    this.times = [];
    this.over = false;
    this.cleared = [];
    this.nextPiece = this.draw();
    this.spawn();
  }
  draw() {
    if (!this.bag.length) {
      this.bag = [0,1,2,3,4,5,6];
      for (let i = 6; i > 0; i--) {
        this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
        const j = (this.seed >>> 16) % (i + 1);
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    return this.bag.pop();
  }
  spawn() {
    this.piece = this.nextPiece;
    this.nextPiece = this.draw();
    this.x = Math.floor((WIDTH - shapes[this.piece].length) / 2);
    this.y = this.rotation = this.gravity = 0;
    this.spawned = this.tick;
    this.over = !this.fits(this.x, this.y, this.rotation);
  }
  fits(x, y, rotation) {
    return cells[this.piece][rotation].every(([dx,dy]) =>
      x + dx >= 0 && x + dx < WIDTH && y + dy >= 0 && y + dy < HEIGHT &&
      !this.board[y + dy][x + dx]);
  }
  lock() {
    this.times.push((this.tick - this.spawned) * TICK_MS);
    for (const [dx,dy] of cells[this.piece][this.rotation]) {
      this.board[this.y + dy][this.x + dx] = this.piece + 1;
    }
    this.cleared = this.board.flatMap((row, i) => row.every(Boolean) ? [i] : []);
    const count = this.cleared.length;
    if (count) {
      this.board = this.cleared.map(emptyRow).concat(this.board.filter(row => !row.every(Boolean)));
      this.score += [0,100,300,500,800][count] * this.level;
      this.lines += count;
      this.level = 1 + Math.floor(this.lines / 10);
    }
    this.spawn();
  }
  step(actions = "") {
    this.tick++;
    this.cleared = [];
    let locked = false;
    for (const action of actions) {
      if (locked) break;
      if (action === "L" || action === "R") {
        const x = this.x + (action === "L" ? -1 : 1);
        if (this.fits(x, this.y, this.rotation)) this.x = x;
      } else if (action === "V") {
        const rotation = (this.rotation + 1) % 4;
        for (const [dx,dy] of kicks) {
          if (this.fits(this.x + dx, this.y + dy, rotation)) {
            this.x += dx;
            this.y += dy;
            this.rotation = rotation;
            break;
          }
        }
      } else if (action === "D" && this.fits(this.x, this.y + 1, this.rotation)) {
        this.y++;
      } else if (action === "D" || action === "C") {
        while (this.fits(this.x, this.y + 1, this.rotation)) this.y++;
        this.lock();
        locked = true;
      }
    }
    if (!locked) {
      const interval = intervals[this.level - 1] ?? 150;
      this.gravity += TICK_MS;
      if (this.gravity >= interval) {
        this.gravity -= interval;
        if (this.fits(this.x, this.y + 1, this.rotation)) this.y++;
        else this.lock();
      }
    }
    if (this.tick >= MAX_TICKS) this.over = true;
  }
  result() {
    const times = [...this.times].sort((a,b) => a - b);
    const median = times.length ? (times[Math.floor((times.length - 1) / 2)] +
      times[Math.floor(times.length / 2)]) / 2 : null;
    return {score: this.score, level: this.level, lines: this.lines,
      median_ms: median, duration_ms: this.tick * TICK_MS};
  }
}
