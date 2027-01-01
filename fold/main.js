// The screen: the board, the buttons and words around it, and the cards that lie over it.
// Mirrors ContentView.swift. Everything is drawn on one canvas in whole device pixels; the
// buttons are found again by where they were drawn when a finger comes down.
import { Music } from './audio.js';
import { ADVANCE, HEIGHT, LINE, drawPinwheel, drawText, pixelRound, textWidth, wrap } from './font.js';
import { Game, clock } from './game.js';
import { G, paint, paintDemo, paintJourney } from './painter.js';
import { fade, island } from './worlds.js';

const canvas = document.getElementById('game');
const room = document.getElementById('room');
const ctx = canvas.getContext('2d', { alpha: false });
const music = new Music();
const game = new Game(music);
if (new URLSearchParams(location.search).has('embed')) document.documentElement.classList.add('embed');

// the stage in device pixels, and the sizes everything is measured in
let dpr = 1;
let WD = 0; // the column the buttons and words keep to, in the middle of the window
let HD = 0;
let FW = 0; // the whole window, which the board fills
let X0 = 0; // where the column begins in it
let u = 1; // how large the interface is against the phone it was drawn for (393 points wide)
let px = 2; // one pixel of lettering, in device pixels
const P = (points) => Math.round(points * u * dpr);

function resize() {
  dpr = window.devicePixelRatio || 1;
  const rw = room.clientWidth;
  const rh = room.clientHeight;
  // a frame not laid out yet has no size: wait for the ResizeObserver rather than show a dot that then jumps
  if (!rw || !rh) return;
  // phone-first: a column of about 9 : 19.5; the sea, the sky and the table go on to both sides of it
  const w = Math.min(rw, rh / 1.6, Math.max(430, (rh * 9) / 19.5));
  FW = Math.max(1, Math.round(rw * dpr));
  HD = Math.max(1, Math.round(rh * dpr));
  WD = Math.min(FW, Math.max(1, Math.round(w * dpr)));
  X0 = Math.floor((FW - WD) / 2);
  canvas.width = FW;
  canvas.height = HD;
  canvas.style.width = `${FW / dpr}px`;
  canvas.style.height = `${HD / dpr}px`;
  u = Math.min(1.6, Math.max(0.55, WD / dpr / 393));
  px = Math.max(1, Math.round(1.7 * u * dpr));
  ctx.imageSmoothingEnabled = false;
}
new ResizeObserver(resize).observe(room);
window.addEventListener('resize', resize);
resize();

// ---- buttons: drawn each frame, and remembered so a touch can find them ----

let widgets = []; // { id, x, y, w, h, layer, action } in device pixels
let layer = 'base';
let held = null; // the touch that is down: { id, start, target, widget, trail }
let layout = { unit: 1, x: 0, y: 0 };

const inside = (r, p) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

/** A chunky button: a thick dark frame, filled with the accent while switched on.
 *  Under the finger it changes colour and sinks, so a press shows. */
function button(id, title, x, y, w, h, radius, action, active = false) {
  const p = game.palette;
  const down = held?.widget?.id === id && held.over;
  const r = P(radius);
  // a hard shadow that the button sinks into when pressed
  pixelRound(ctx, x + 2 * px, y + 2 * px, w, h, r, px, fade(p.dark, 0.35));
  const o = down ? px : 0;
  pixelRound(ctx, x + o, y + o, w, h, r, px, p.dark);
  pixelRound(ctx, x + o + 2 * px, y + o + 2 * px, w - 4 * px, h - 4 * px, r - 2 * px, px, down ? (active ? p.light : p.accent) : active ? p.accent : p.light);
  const tw = textWidth([...title].length) * px;
  drawText(ctx, title, x + o + Math.round((w - tw) / 2), y + o + Math.round((h - HEIGHT * px) / 2), px, p.dark);
  widgets.push({ id, x, y, w, h, layer, action });
}

/** lines of lettering, each set in the middle of `w`, the block starting at `y`; returns its height */
function paragraph(lines, x, y, w, color, centred = true) {
  lines.forEach((line, n) => {
    const lx = centred ? Math.round((w - textWidth(line.length) * px) / 2 / px) * px : 0;
    drawText(ctx, line, x + lx, y + n * LINE * px, px, color);
  });
  return lines.length ? (LINE * (lines.length - 1) + HEIGHT) * px : 0;
}

const fit = (text, w) => wrap(text, Math.max(1, Math.floor((w / px + 1) / ADVANCE)));
const blockHeight = (n) => (n ? (LINE * (n - 1) + HEIGHT) * px : 0);
const centredText = (text, y, color, size = px) => drawText(ctx, text, Math.round((WD - textWidth(text.length) * size) / 2), y, size, color);

function dim(alpha) {
  ctx.fillStyle = fade(game.palette.dark, alpha);
  ctx.fillRect(-X0, 0, FW, HD);
}

/** a card of paper; one that lies on the board, not over it, throws a shadow */
function paper(x, y, w, h, radius, shadow = false) {
  if (shadow) pixelRound(ctx, x + 2 * px, y + 2 * px, w, h, P(radius), px, fade(game.palette.dark, 0.35));
  pixelRound(ctx, x, y, w, h, P(radius), px, game.palette.light);
}

// ---- the frame ----

/** the table the game lies on goes on beyond the column, to the edges of the window: the island's paper, or the cover's sky */
const SKY = '#ece6da';
let shownTable = '';
const starAt = [0, 0, 0]; // when each pinwheel on the result card arrived

function frame() {
  requestAnimationFrame(frame);
  game.tick();
  const p = game.palette;
  const table = game.screen === 'title' ? SKY : island.pale;
  if (table !== shownTable) {
    shownTable = table;
    document.documentElement.style.background = table;
    document.body.style.background = table;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', table);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = table;
  ctx.fillRect(0, 0, FW, HD);
  widgets = [];
  layer = 'base';

  // the board fills the window; the buttons and the words lie on it, in the column
  layout = game.layout({ w: FW / dpr, column: WD / dpr, h: HD / dpr, scale: dpr, u });
  const unit = layout.unit * dpr;
  const jolt = game.shake > 0 ? (game.shake % 2 === 0 ? -1 : 1) * unit : 0;
  const board = game.board;
  paint(new G(ctx, [unit, 0, 0, unit, Math.round(layout.x * dpr + jolt), Math.round(layout.y * dpr)]), board);
  if (game.screen === 'map') paintJourney(ctx, board, X0 + P(28), HD - P(10 + 54), WD - 2 * P(28), P(54), u * dpr);
  ctx.setTransform(1, 0, 0, 1, X0, 0);

  // top row: the way back on the left, the options on the right
  const side = P(18);
  const topY = P(8);
  const rowH = P(34);
  const headY = topY + rowH + P(14);
  if (game.screen === 'level') button('back', '< map', side, topY, textWidth(5) * px + P(22), rowH, 17, () => game.toMap());
  else if (game.screen === 'map') button('back', '< title', side, topY, textWidth(7) * px + P(22), rowH, 17, () => game.toTitle());
  button('options', '≡', WD - side - P(46), topY, P(46), rowH, 17, () => game.openMenu());

  // in a level its name; on the map the level's name stands big over the sheet, so the small line names the island
  if (game.screen === 'map') centredText(island.title, headY, fade(p.dark, 0.7));
  else if (game.screen === 'level') centredText(game.headline, headY, p.dark, px * 2);

  // what the game has to say, resting on the bottom row; in a level on a strip of paper of its own
  const barH = P(42);
  const barY = HD - P(10) - barH;
  const textX = side + P(10);
  const textW = WD - 2 * textX;
  if (game.screen === 'level') {
    const pad = P(18);
    const lines = fit(game.message, WD - 2 * side - 2 * pad);
    if (lines.length) {
      const w = Math.max(...lines.map((l) => textWidth(l.length))) * px + 2 * pad;
      const h = blockHeight(lines.length) + 2 * pad;
      const y = barY - P(14) - h;
      paper(Math.round((WD - w) / 2), y, w, h, 14, true);
      paragraph(lines, Math.round((WD - w) / 2) + pad, y + pad, w - 2 * pad, p.dark);
    }
  } else {
    const wide = WD - 2 * P(12);
    const lines = fit(game.message, wide);
    const foot = game.screen === 'map' ? HD - P(10 + 54 + 34) : HD - P(24);
    paragraph(lines, P(12), foot - blockHeight(lines.length), wide, game.screen === 'map' ? p.dark : p.light);
  }

  // bottom row: each button as wide as its word, with air between them, then the count
  if (game.screen === 'level') {
    const status = `FOLDS ${game.sheet.folds}`;
    const statusW = textWidth(status.length) * px;
    const wu = textWidth(4) * px + P(30);
    const wr = textWidth(5) * px + P(30);
    const wq = P(46);
    const gap = Math.max(P(8), Math.floor((textW - wu - wr - wq - statusW) / 3));
    let x = textX;
    button('undo', 'undo', x, barY, wu, barH, 21, () => game.undo(), game.undoHelps);
    x += wu + gap;
    button('reset', 'reset', x, barY, wr, barH, 21, () => game.reset());
    x += wr + gap;
    button('help', '?', x, barY, wq, barH, 21, () => game.openHelp(), game.helpOffered);
    drawText(ctx, status, textX + textW - statusW, barY + Math.round((barH - HEIGHT * px) / 2), px, p.dark);
  }

  // cards lie over everything, buttons included
  if (game.card) drawCard(game.card);
  if (game.resultUp && game.result) drawResult(game.result);
  if (game.menuOpen) drawMenu();
  if (game.helpOpen) drawHelp();
  if (!game.card && !game.menuOpen && !game.helpOpen && game.notice) drawNotice(game.notice); // after any element card
}

/** A short explanation of one element: a little film of what it does, its name, and what it does. */
function drawCard(el) {
  const p = game.palette;
  dim(0.3);
  const x = P(24);
  const w = WD - 2 * x;
  const pad = P(22);
  const lines = fit(el.text, w - 2 * pad);
  // the film plays on a strip of the table: each tile is 10 art pixels, drawn 40 points wide
  const du = Math.max(1, Math.round(4 * u * dpr));
  const inset = 3 * du;
  const filmW = el.demo.rows.length * 10 * du + 2 * inset;
  const filmH = 10 * du + 2 * inset;
  const h = pad + filmH + P(14) + HEIGHT * px + P(14) + blockHeight(lines.length) + pad;
  const y = Math.round((HD - h) / 2);
  pixelRound(ctx, x, y, w, h, P(18), px, p.light);
  pixelRound(ctx, x + pad, y + pad, filmW, filmH, P(10), px, island.pale);
  const left = X0 + x + pad;
  const g = new G(ctx, [du, 0, 0, du, left + inset, y + pad + inset], [left, y + pad, left + filmW, y + pad + filmH]);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  paintDemo(g, { palette: p, now: game.now }, el, game.now);
  ctx.setTransform(1, 0, 0, 1, X0, 0);
  drawText(ctx, el.title, x + pad, y + pad + filmH + P(14), px, p.dark);
  paragraph(lines, x + pad, y + pad + filmH + P(14) + HEIGHT * px + P(14), w - 2 * pad, p.dark, false);
}

/** A popup: a pinwheel, a title, a few lines. In a level it has only its words, and lies low over a sheet that can be played at once. */
function drawNotice(notice) {
  const p = game.palette;
  const low = game.screen === 'level';
  layer = low ? 'base' : 'notice';
  if (!low) dim(0.3);
  const x = P(24);
  const w = WD - 2 * x;
  const pad = P(22);
  const lines = fit(notice.text, w - 2 * pad);
  const wheel = 22 * px;
  const headH = low ? 0 : P(6) + wheel + P(6) + P(14) + HEIGHT * px + P(14);
  const h = pad + headH + blockHeight(lines.length) + pad;
  const y = low ? HD - P(82) - h : Math.round((HD - h) / 2);
  paper(x, y, w, h, 18, low);
  widgets.push({ id: 'notice', x, y, w, h, layer, action: () => game.dismissNotice() });
  if (!low) {
    ctx.save();
    ctx.translate(WD / 2, y + pad + P(6) + wheel / 2);
    ctx.rotate(game.now * (Math.PI / 3));
    drawPinwheel(ctx, -wheel / 2, -wheel / 2, 2 * px, p.accent, p.dark);
    ctx.restore();
    centredText(notice.title.toUpperCase(), y + pad + P(6) + wheel + P(6) + P(14), p.dark);
  }
  paragraph(lines, x + pad, y + pad + headH, w - 2 * pad, p.dark);
}

/** The card of the ? button: a hint for whoever is stuck, or the tiles on this sheet explained. */
function drawHelp() {
  layer = 'help';
  dim(0.25);
  const x = P(24);
  const w = WD - 2 * x;
  const pad = P(22);
  const lineH = HEIGHT * px;
  const h = pad + lineH + P(18) + P(42) + P(14) + P(42) + pad;
  let y = HD - P(82) - h;
  paper(x, y, w, h, 18);
  widgets.push({ id: 'help-card', x, y, w, h, layer, action: null });
  y += pad;
  centredText('STUCK?', y, game.palette.dark);
  y += lineH + P(18);
  button('hint', 'a hint', x + pad, y, w - 2 * pad, P(42), 21, () => game.showHint(), true);
  y += P(42) + P(14);
  button('tiles', 'the tiles', x + pad, y, w - 2 * pad, P(42), 21, () => game.showHelp());
}

/** The card that comes up when a level is solved: its pinwheels, arriving one by one, the fold count, and where to go next. */
function drawResult(result) {
  const p = game.palette;
  layer = 'result';
  dim(0.3);
  const x = P(28);
  const w = WD - 2 * x;
  const pad = P(24);
  const gap = P(16);
  const inner = w - 2 * pad;
  const wheel = 22 * px;
  const lineH = HEIGHT * px;
  let h = pad + lineH + gap + P(4) + wheel + P(4) + gap + lineH;
  h += gap + P(46) + pad;
  let y = Math.round((HD - h) / 2);
  pixelRound(ctx, x, y, w, h, P(18), px, p.light);
  y += pad;
  centredText(game.headline.toUpperCase(), y, p.dark);
  y += lineH + gap + P(4);
  for (let i = 0; i < 3; i++) {
    const lit = i < game.starsShown;
    if (!lit) starAt[i] = 0;
    else if (!starAt[i]) starAt[i] = game.now;
    // each one spins once as it arrives, and grows to its full size
    const t = lit ? Math.min(1, (game.now - starAt[i]) / 0.7) : 0;
    const e = 1 - (1 - t) ** 2;
    const cx = WD / 2 + (i - 1) * (wheel + 5 * px);
    ctx.save();
    ctx.translate(Math.round(cx), y + wheel / 2);
    if (lit && t < 1) ctx.rotate(e * 2 * Math.PI);
    const scale = lit ? 0.75 + 0.25 * e : 0.75;
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.globalAlpha = lit ? 1 : 0.18;
    drawPinwheel(ctx, -wheel / 2, -wheel / 2, 2 * px, p.accent, p.dark, lit);
    ctx.restore();
  }
  y += wheel + P(4) + gap;
  centredText(`FOLDED IN ${result.folds}`, y, p.dark);
  y += lineH;
  y += gap;
  // with pinwheels still to win, trying again is the first thing offered. One way on, never two: to the next level,
  // or to the map where there is none or the road forks
  const next = game.nextLevel;
  const all = result.stars === 3;
  const choices = [
    ['retry', () => game.reset(), !all],
    next == null ? ['map', () => game.toMap(), all] : ['next', () => game.toNext(), all],
  ];
  const space = P(10);
  const bw = Math.floor((inner - space * (choices.length - 1)) / choices.length);
  choices.forEach(([title, action, active], i) => button(title, title, x + pad + i * (bw + space), y, bw, P(46), 14, action, active));
}

/** The options: music, sound and (where the browser can) vibration, each on or off. */
function drawMenu() {
  const p = game.palette;
  layer = 'menu';
  dim(0.3);
  const rows = [
    ['music', game.musicOn, () => game.toggleMusic()],
    ['sound', game.soundOn, () => game.toggleSound()],
  ];
  if (game.canVibrate) rows.push(['vibration', game.hapticsOn, () => game.toggleHaptics()]);
  const w = Math.min(P(290), WD - 2 * P(12));
  const x = Math.round((WD - w) / 2);
  const pad = P(24);
  const gap = P(12);
  const lineH = HEIGHT * px;
  const h = pad + lineH + P(4) + rows.length * (gap + P(38)) + gap + P(6) + P(42) + pad;
  let y = Math.round((HD - h) / 2);
  const card = { id: 'menu-card', x, y, w, h, layer, action: null };
  pixelRound(ctx, x, y, w, h, P(18), px, p.light);
  widgets.push(card); // a tap on the card itself does nothing; one beside it closes the options
  y += pad;
  centredText('OPTIONS', y, p.dark);
  y += lineH + P(4);
  // one switch: its name on the left, and a pill that says and shows whether it is on
  for (const [name, on, action] of rows) {
    y += gap;
    drawText(ctx, name, x + pad, y + Math.round((P(38) - lineH) / 2), px, p.dark);
    button(name, on ? 'on' : 'off', x + w - pad - P(74), y, P(74), P(38), 19, action, on);
    y += P(38);
  }
  y += gap + P(6);
  button('done', 'done', x + pad, y, w - 2 * pad, P(42), 21, () => game.closeMenu(), true);
}

// ---- touch and mouse ----

const point = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};
/** in device pixels of the column, where the buttons are */
const device = (p) => ({ x: p.x * dpr - X0, y: p.y * dpr });

/** what a touch that comes down now would land on */
function targetAt(p) {
  const top = game.noticeBlocks ? 'notice' : game.menuOpen ? 'menu' : game.helpOpen ? 'help' : game.resultUp && game.result ? 'result' : game.card ? 'card' : 'base';
  if (top === 'notice' || top === 'card') return { kind: top };
  const d = device(p);
  // the last one drawn lies on top
  for (let i = widgets.length - 1; i >= 0; i--) {
    const w = widgets[i];
    if (w.layer === top && inside(w, d)) return w.action ? { kind: 'button', widget: w } : { kind: 'none' };
  }
  return { kind: { menu: 'beside-menu', help: 'beside-help', result: 'none' }[top] ?? 'board' };
}

canvas.addEventListener('pointerdown', (e) => {
  if (held || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault();
  music.unlock();
  const p = point(e);
  held = { id: e.pointerId, start: p, last: p, trail: [{ p, t: clock() }], ...targetAt(p), over: true };
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {}
  if (held.kind === 'board') game.press(p, layout);
});

canvas.addEventListener('pointermove', (e) => {
  if (!held || e.pointerId !== held.id) return;
  const p = point(e);
  held.last = p;
  held.trail.push({ p, t: clock() });
  if (held.trail.length > 6) held.trail.shift();
  if (held.kind === 'button') held.over = inside(held.widget, device(p));
  else if (held.kind === 'board') game.press(p, layout);
});

function lift(e, cancelled) {
  if (!held || e.pointerId !== held.id) return;
  const h = held;
  held = null;
  const p = cancelled ? h.last : point(e);
  if (cancelled) return h.kind === 'board' ? game.cancelTouch() : undefined;
  music.unlock();
  switch (h.kind) {
    case 'notice':
      return game.dismissNotice();
    case 'card':
      return game.dismissCard();
    case 'beside-menu':
      return game.closeMenu();
    case 'beside-help':
      return game.closeHelp();
    case 'button':
      if (inside(h.widget, device(p))) h.widget.action();
      return;
    case 'board': {
      // where the finger was heading as it lifted: a flick carries a fold over
      const first = h.trail.find((s) => clock() - s.t < 0.1) ?? h.trail[h.trail.length - 1];
      const dt = Math.max(0.016, clock() - first.t);
      const flick = { x: p.x + ((p.x - first.p.x) / dt) * 0.15, y: p.y + ((p.y - first.p.y) / dt) * 0.15 };
      return game.touch(h.start, p, flick, layout);
    }
    default:
  }
}
canvas.addEventListener('pointerup', (e) => lift(e, false));
canvas.addEventListener('pointercancel', (e) => lift(e, true));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'wheel',
  (e) => {
    // where the game has nothing to move, the page around it scrolls on
    if (game.scroll(e.deltaY * (e.deltaMode === 1 ? 16 : 1))) e.preventDefault();
  },
  { passive: false },
);

// A keyboard, where there is one: arrows sail, shift + arrow folds, z takes back,
// r starts the sheet again, escape leads back, enter chooses.
const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  music.unlock();
  const dir = ARROWS[e.key];
  const go = e.key === 'Enter' || e.key === ' ';
  if (!dir && !go && !['Escape', 'z', 'Z', 'u', 'U', 'r', 'R'].includes(e.key)) return;
  e.preventDefault();
  if (e.repeat && !dir) return;
  if (game.noticeBlocks || (game.notice && go)) return game.dismissNotice();
  if (game.card) return game.dismissCard();
  if (game.menuOpen) return e.key === 'Escape' || go ? game.closeMenu() : undefined;
  if (game.helpOpen) return e.key === 'Escape' ? game.closeHelp() : go ? game.showHint() : undefined;
  if (game.resultUp && game.result) {
    if (go) return game.result.stars < 3 ? game.reset() : game.nextLevel != null ? game.toNext() : game.toMap();
    if (e.key === 'Escape') return game.toMap();
    if (e.key === 'r' || e.key === 'R') return game.reset();
    return;
  }
  switch (game.screen) {
    case 'title':
      if (go) game.hasProgress ? game.continueGame() : game.newGame();
      return;
    case 'map':
      if (game.sailOn != null) return; // the boat is sailing on by itself
      if (dir) game.mapSwipe(dir);
      else if (go) game.enterLevel();
      else if (e.key === 'Escape') game.toTitle();
      return;
    default:
      if (game.levelClose != null || game.now - game.levelOpened < 0.4) return;
      if (dir) {
        if (e.shiftKey) {
          game.hush();
          game.fold(dir);
        } else game.move(dir);
      } else if (e.key === 'z' || e.key === 'Z' || e.key === 'u' || e.key === 'U') game.undo();
      else if (e.key === 'r' || e.key === 'R') game.reset();
      else if (e.key === 'Escape') game.toMap();
  }
});

// neither music nor sound while the page is not looked at
document.addEventListener('visibilitychange', () => game.setActive(!document.hidden));

requestAnimationFrame(frame);
