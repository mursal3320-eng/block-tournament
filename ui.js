import {Game, WIDTH, HEIGHT, TICK_MS, MAX_ACTIONS_PER_TICK, cells} from "./engine.js";

const byId = id => document.getElementById(id);
const form = byId("player-form");
const board = byId("board").getContext("2d");
const preview = byId("next").getContext("2d");
const controls = [...document.querySelectorAll("[data-action]")];
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const palette = ["#50d7f7", "#ffd558", "#ad93ff", "#6492ff", "#ffad61", "#83eb92", "#ff7799"];
const keys = {ArrowLeft: "L", ArrowRight: "R", ArrowUp: "V", ArrowDown: "D", Space: "C"};
const repeatable = new Set(["L", "R", "D"]);
const held = new Map();
const number = new Intl.NumberFormat("ru-RU");
const seconds = new Intl.NumberFormat("ru-RU", {maximumFractionDigits: 2, minimumFractionDigits: 2});
const playerKey = "kvanto.player";
let state = "setup";
let game;
let queue = [], flashRows = [], flashUntil = 0, renderedPiece;
let lastTime = 0, accumulator = 0;

const pattern = [
  ".....1.....",
  "....222....",
  "..2222222..",
  ".200000002.",
  "42000000024",
  "42000000024",
  ".200000002.",
  "..2222222..",
  "...22.22..."
];
pattern.forEach((row, y) => [...row].forEach((value, x) => {
  if (value === ".") return;
  const tile = document.createElement("i");
  tile.style.setProperty("--tile", palette[Number(value)]);
  tile.style.gridArea = `${y+1} / ${x+1}`;
  if (y === 4 && (x === 3 || x === 7)) tile.className = "eye";
  if (y === 5 && x === 5) tile.className = "smile";
  byId("art").append(tile);
}));
for (let n = 1; n <= 11; n++) form.elements.grade.add(new Option(n, n));

function timeLabel(ms) {
  return ms === null ? "—" : `${seconds.format(ms / 1000)} с`;
}

function setState(nextState) {
  state = nextState;
  byId("arena").hidden = nextState === "setup";
  byId("stage").dataset.state = nextState;
  byId("setup").hidden = nextState !== "setup";
  byId("pause-overlay").hidden = nextState !== "paused";
  byId("result-overlay").hidden = nextState !== "result";
  byId("pause").disabled = nextState !== "playing";
  for (const button of controls) button.disabled = nextState !== "playing";
  held.clear();
  queue = [];
}

function block(context, x, y, size, index, ghost = false) {
  const color = palette[index];
  const gap = Math.max(1, size / 18);
  const inset = size - gap * 2;
  context.beginPath();
  context.roundRect(x + gap, y + gap, inset, inset, size / 6);
  if (ghost) {
    context.globalAlpha = .53;
    context.strokeStyle = color;
    context.lineWidth = Math.max(1, size / 20);
    context.stroke();
    context.globalAlpha = 1;
    return;
  }
  const gradient = context.createLinearGradient(0, y, 0, y + size);
  gradient.addColorStop(0, color);
  gradient.addColorStop(.76, color);
  gradient.addColorStop(1, "#252443");
  context.fillStyle = gradient;
  context.fill();
  context.fillStyle = "#ffffff52";
  context.beginPath();
  context.roundRect(x + gap * 2.6, y + gap * 2.4, inset - gap * 3.2, size / 10, size / 15);
  context.fill();
  context.strokeStyle = "#17183161";
  context.lineWidth = 1;
  const mark = size * .055;
  const markY = y + size * .59;
  for (let dot = 0; dot <= index % 4; dot++) {
    context.beginPath();
    context.arc(x + size * (.34 + dot * .105), markY, mark, 0, 2 * Math.PI);
    context.stroke();
  }
  if (index >= 4) {
    context.beginPath();
    context.moveTo(x + size * .32, y + size * .72);
    context.lineTo(x + size * .68, y + size * .72);
    context.stroke();
  }
}

function render(now) {
  const tile = board.canvas.width / WIDTH;
  board.fillStyle = "#0e1128";
  board.fillRect(0, 0, board.canvas.width, board.canvas.height);
  board.fillStyle = "#191f40";
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      board.fillRect(x * tile + 1, y * tile + 1, tile - 2, tile - 2);
    }
  }
  game.board.forEach((row, y) => row.forEach((value, x) => {
    if (value) block(board, x * tile, y * tile, tile, value - 1);
  }));
  if (state === "playing" && !motion.matches && flashUntil > now) {
    board.fillStyle = `rgba(226, 255, 149, ${(flashUntil - now) / 400})`;
    for (const y of flashRows) board.fillRect(0, y * tile, board.canvas.width, tile);
  }
  if (!game.over) {
    const coordinates = cells[game.piece][game.rotation];
    let target = game.y;
    while (game.fits(game.x, target + 1, game.rotation)) target++;
    for (const [dx, dy] of coordinates) {
      block(board, (game.x + dx) * tile, (target + dy) * tile, tile, game.piece, true);
      block(board, (game.x + dx) * tile, (game.y + dy) * tile, tile, game.piece);
    }
  }
  if (renderedPiece !== game.nextPiece) {
    renderedPiece = game.nextPiece;
    preview.clearRect(0, 0, 128, 84);
    const points = cells[renderedPiece][0];
    const maxX = Math.max(...points.map(([x]) => x));
    const minY = Math.min(...points.map(([, y]) => y));
    const maxY = Math.max(...points.map(([, y]) => y));
    const size = 25;
    for (const [x, y] of points) {
      block(preview, x * size + (128 - (maxX + 1) * size) / 2,
            (y - minY) * size + (84 - (maxY - minY + 1) * size) / 2, size, renderedPiece);
    }
    preview.canvas.setAttribute("aria-label", `Следующая фигура: ${"IOTJLSZ"[renderedPiece]}`);
  }
}

function updateScore() {
  byId("score").textContent = number.format(game?.score ?? 0);
  byId("level").textContent = game?.level ?? 1;
  byId("lines").textContent = game?.lines ?? 0;
}

function enqueue(action) {
  if (state === "playing" && queue.length < MAX_ACTIONS_PER_TICK) queue.push(action);
}

function press(key, action) {
  if (held.has(key)) return;
  enqueue(action);
  if (repeatable.has(action)) {
    held.set(key, {action, next: game.tick + (action === "D" ? 4 : 8)});
  }
}

function frame(now) {
  if (state === "playing") {
    accumulator += Math.min(250, Math.max(0, now - lastTime));
    lastTime = now;
    if (document.hidden) {
      accumulator = 0;
      pause();
    } else {
      while (accumulator >= TICK_MS && state === "playing") {
        for (const input of held.values()) {
          if (input.next <= game.tick + 1) {
            enqueue(input.action);
            input.next += input.action === "D" ? 2 : 3;
          }
        }
        const actions = queue.join("");
        queue = [];
        game.step(actions);
        accumulator -= TICK_MS;
        if (game.cleared.length) {
          flashRows = game.cleared;
          flashUntil = now + 140;
          updateScore();
        }
        if (game.over) showResult();
      }
      render(now);
    }
  }
  requestAnimationFrame(frame);
}

function pause() {
  if (state !== "playing") return;
  setState("paused");
  byId("resume").focus({preventScroll: true});
}
byId("pause").addEventListener("click", pause);
byId("resume").addEventListener("click", () => {
  setState("playing");
  lastTime = performance.now();
});
window.addEventListener("keydown", event => {
  if (state !== "playing" || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest?.("input, select, textarea, [contenteditable]")) return;
  if (event.code === "Escape") {
    event.preventDefault();
    pause();
  } else if (keys[event.code]) {
    event.preventDefault();
    if (!event.repeat) press(event.code, keys[event.code]);
  }
});
window.addEventListener("keyup", event => held.delete(event.code));
window.addEventListener("blur", () => { held.clear(); queue = []; });
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });

for (const button of controls) {
  button.addEventListener("pointerdown", event => {
    if (state !== "playing" || event.button !== 0) return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    press(`pointer:${event.pointerId}`, button.dataset.action);
  });
  const release = event => held.delete(`pointer:${event.pointerId}`);
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(name, release);
  }
  button.addEventListener("click", event => {
    if (event.detail === 0) enqueue(button.dataset.action);
  });
}
document.querySelector(".controls").addEventListener("contextmenu", event => event.preventDefault());

function remember(key, value) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch { /* The in-memory copy stays available in private browsing. */ }
}

function read(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); }
  catch { return null; }
}

function resetSetup(change = false) {
  if (change) {
    form.reset();
    remember(playerKey, null);
    byId("change-player").hidden = true;
    form.querySelectorAll("input").forEach(input => input.setCustomValidity(""));
  }
  game = null;
  flashUntil = 0;
  renderedPiece = undefined;
  setState("setup");
  window.scrollTo(0, 0);
}

form.elements.letter.oninput = event => {
  event.target.value = event.target.value.toUpperCase();
};
for (const key of ["name", "surname"]) {
  const input = form.elements[key];
  input.oninput = () => input.setCustomValidity("");
}
byId("change-player").onclick = () => resetSetup(true);
byId("change-after").onclick = () => resetSetup(true);
byId("again").onclick = () => resetSetup();
byId("exit-game").onclick = () => resetSetup();

form.onsubmit = event => {
  event.preventDefault();
  if (state !== "setup") return;
  for (const key of ["name", "surname"]) {
    const field = form.elements[key];
    field.value = field.value.normalize("NFC").trim().replace(/\s+/gu, " ");
    if (!/^\p{L}+(?:[ -]\p{L}+)*$/u.test(field.value)) {
      field.setCustomValidity("Используйте буквы, дефис или пробел.");
      field.reportValidity();
      return;
    }
  }
  const player = Object.fromEntries(new FormData(form));
  remember(playerKey, player);
  byId("change-player").hidden = false;
  byId("player-result").textContent = player.surname + " " + player.name + " · " + player.grade + player.letter;
  game = new Game(crypto.getRandomValues(new Uint32Array(1))[0]);
  setState("playing");
  window.scrollTo(0, 0);
  updateScore();
  accumulator = 0;
  lastTime = performance.now();
  if (document.hidden) pause();
};

function displayResult(result) {
  byId("final-score").textContent = number.format(result.score);
  byId("final-level").textContent = "Уровень " + result.level;
  byId("final-lines").textContent = "Линий " + result.lines;
  byId("final-time").textContent = timeLabel(result.median_ms);
}

function showResult() {
  setState("result");
  const result = game.result();
  displayResult(result);
  byId("again").focus({preventScroll: true});
}

const lastPlayer = read(playerKey);
if (lastPlayer) {
  for (const key of ["surname", "name", "grade", "letter"]) form.elements[key].value = lastPlayer[key];
  byId("change-player").hidden = false;
}
requestAnimationFrame(frame);
