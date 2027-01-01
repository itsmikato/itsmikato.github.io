// Draws the desk in art pixels. Mirrors Painter.swift and the cover of Theatre.swift: every picture and timing is the
// app's. The context arrives scaled so that one unit is one art pixel; every fill is snapped to whole device pixels to
// keep the edges hard.
import { GLYPHS, HEIGHT, PINWHEEL, textWidth } from './font.js';
import { LETTERS, PICTURES } from './leaf.js';
import { creaseFor, fold, isWon, move, parseLevel } from './logic.js';
import { fade, island } from './worlds.js';

export const T = 10; // a tile, in art pixels
/** the choices on the cover, in art pixels below the horizon */
export const STRIP_H = 13;
export const titleStrip = (n) => 47 + n * (STRIP_H + 4);
/** how long a covered goal takes to go */
export const GONE_TIME = 0.95;
/** how long the boat knocks against what stops it, and how long the water behind it stays parted */
export const KNOCK_TIME = 0.7;
export const WAKE_TIME = 1.1;

/** round half away from zero, as Swift's rounded() does */
const rnd = (v) => (v < 0 ? -Math.round(-v) : Math.round(v));
const clamp01 = (p) => Math.min(1, Math.max(0, p));
export const smooth = (p) => {
  const q = clamp01(p);
  return q * q * (3 - 2 * q);
};

/**
 * A drawing context that is passed by value, like SwiftUI's: translate, scale, rotate, clip and round
 * each give back a new one. It keeps its own transform so that fills can be snapped to pixels.
 */
export class G {
  constructor(ctx, m, box = null, sheet = null) {
    this.ctx = ctx;
    this.m = m; // [a, b, c, d, e, f]
    this.box = box; // [x0, y0, x1, y1] in device pixels: nothing is drawn beyond it
    this.sheet = sheet; // the same in art pixels, with rounded corners
  }
  translate(x, y) {
    const [a, b, c, d, e, f] = this.m;
    return new G(this.ctx, [a, b, c, d, e + a * x + c * y, f + b * x + d * y], this.box);
  }
  scale(sx, sy) {
    const [a, b, c, d, e, f] = this.m;
    return new G(this.ctx, [a * sx, b * sx, c * sy, d * sy, e, f], this.box);
  }
  /** scaled around a line or a point that stays where it is */
  turn(x, y, sx, sy) {
    return this.translate(x, y).scale(sx, sy).translate(-x, -y);
  }
  rotate(r) {
    if (r === 0) return this;
    const [a, b, c, d, e, f] = this.m;
    const k = Math.cos(r);
    const s = Math.sin(r);
    return new G(this.ctx, [a * k + c * s, b * k + d * s, c * k - a * s, d * k - b * s, e, f], this.box);
  }
  /** a rectangle in device pixels, its corners in order */
  device(x, y, w, h) {
    const [a, , , d, e, f] = this.m;
    const x0 = Math.round(e + a * x);
    const x1 = Math.round(e + a * (x + w));
    const y0 = Math.round(f + d * y);
    const y1 = Math.round(f + d * (y + h));
    return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
  }
  clip(x, y, w, h) {
    const n = this.device(x, y, w, h);
    const o = this.box;
    return new G(this.ctx, this.m, o ? [Math.max(n[0], o[0]), Math.max(n[1], o[1]), Math.min(n[2], o[2]), Math.min(n[3], o[3])] : n, this.sheet);
  }
  /** only what lies on a sheet of paper from here on: its four corners are rounded off a little */
  round(x, y, w, h) {
    return new G(this.ctx, this.m, this.box, [x, y, x + w, y + h]);
  }
  fill(x, y, w, h, color) {
    const s = this.sheet;
    if (!s) return this.rect(x, y, w, h, color);
    const x0 = Math.max(x, s[0]);
    const x1 = Math.min(x + w, s[2]);
    let y0 = Math.max(y, s[1]);
    let y1 = Math.min(y + h, s[3]);
    if (x1 <= x0 || y1 <= y0) return;
    if (x0 >= s[0] + 2 && x1 <= s[2] - 2) return this.rect(x0, y0, x1 - x0, y1 - y0, color);
    // the two rows at the top and at the bottom are set in: 2 and 1
    const row = (top, inset) => {
      const from = Math.max(y0, top);
      const to = Math.min(y1, top + 1);
      const l = Math.max(x0, s[0] + inset);
      const r = Math.min(x1, s[2] - inset);
      if (to > from && r > l) this.rect(l, from, r - l, to - from, color);
    };
    row(s[1], 2);
    row(s[1] + 1, 1);
    row(s[3] - 2, 1);
    row(s[3] - 1, 2);
    y0 = Math.max(y0, s[1] + 2);
    y1 = Math.min(y1, s[3] - 2);
    if (y1 > y0) this.rect(x0, y0, x1 - x0, y1 - y0, color);
  }
  rect(x, y, w, h, color) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    if (this.m[1] !== 0 || this.m[2] !== 0) {
      // turned: drawn as it falls, a hair larger so no seams show between neighbours
      const grow = 0.6 / Math.hypot(this.m[0], this.m[1]);
      ctx.setTransform(...this.m);
      ctx.fillRect(x, y, w + grow, h + grow);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return;
    }
    let [x0, y0, x1, y1] = this.device(x, y, w, h);
    const o = this.box;
    if (o) {
      x0 = Math.max(x0, o[0]);
      y0 = Math.max(y0, o[1]);
      x1 = Math.min(x1, o[2]);
      y1 = Math.min(y1, o[3]);
    }
    if (x1 > x0 && y1 > y0) ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
  image(img, x, y, w, h) {
    const [x0, y0, x1, y1] = this.device(x, y, w, h);
    const o = this.box;
    this.ctx.save();
    if (o) {
      this.ctx.beginPath();
      this.ctx.rect(o[0], o[1], Math.max(0, o[2] - o[0]), Math.max(0, o[3] - o[1]));
      this.ctx.clip();
    }
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0);
    this.ctx.restore();
  }
}

// ---- colours: what lies on the sheets has the same colour on every island ------

const WHITE = '#fffefa';
const LINE = '#202946';
const GOAL = { light: '#db4a34', dark: '#a83323' }; // the one red: where the way leads
const BOAT = { light: '#929eb7', dark: '#4e618f' };
const PIN = '#7887a9';
/** a mountain is a folded point: its four sides, from the lit one round to the one in shade */
const SIDES = ['#7887a9', '#526491', '#394872', '#2b3759'];
const DOT = '#bdc3ce'; // where the tiles meet
const SHADES = { l: '#bfc5cf', m: SIDES[0], b: SIDES[1], k: SIDES[2], s: SIDES[3], x: LINE, o: WHITE };

// ---- sprites ---------------------------------------------------------------------

/** the boat on the map: white paper, light on the left and in shade on the right */
const PAPER_BOAT = ['.......x.......', '......xox......', '.....xooax.....', '....xoooaax....', 'x..xooooaaax..x', 'xaxxxxxxxxxxxdx', 'xaaaaaaaddddddx', '.xaaaaaadddddx.', '..xaaaaaddddx..', '...xxxxxxxxx...'];
const BOAT_PAPER = { o: WHITE, a: '#e3e6ea', d: '#c3c9d3' };
/** the paper boat in a level, one tile wide */
const SMALL_BOAT = ['..........', '....lm....', '...llmm...', '..lllmmm..', 'b.lllmmm.k', 'bbbllmmkkk', 'bbbbbkkkkk', '.bbbbkkkk.', '..bbbkkk..', '..........'];
/** and on the line under the map */
const PLAYER = ['..........', '....xx....', '....xx....', '...xoox...', '...xoox...', 'x.xoooox.x', 'xxxxxxxxxx', '.xaaaaaax.', '..xxxxxx..', '..........'];
/** a pin from above: a round head with four sides */
const PIN_HEAD = ['..........', '..........', '...mmbb...', '..mmmbbb..', '..mmobbb..', '..bbbkkk..', '..bbbkkk..', '...bbkk...', '..........', '..........'];
const FLAG = ['..........', '..saa.....', '..saaaa...', '..saaaaaa.', '..sdddddd.', '..sdddd...', '..sdd.....', '..s.......', '..s.......', '..s.......'];
/** The end of the island: binoculars on a post, small for the line under the map and larger on it. */
const GLASS = ['.......xx.', '.....xxxaa', '...xxxxxaa', '.xxxxxxxx.', 'xxxxxxx...', 'xx.xx.....', '...xx.....', '...xx.....', '...xx.....', '.xxxxxx...'];
const LOOKOUT = ['..........xx..', '........xxxaa.', '......xxxxxaaa', '....xxxxxxxaaa', '..xxxxxxxxxxa.', 'xxxxxxxxxxx...', 'xxxxxxxxx.....', 'xx..xxx.......', '.....xx.......', '.....xx.......', '.....xx.......', '.....xx.......', '....xxxx......', '..xxxxxxxx....'];
const MILL = ['....aa....', '....aa....', '....aa....', '.aaaxxaaa.', '.aaaxxaaa.', '....aa....', '...xaax...', '...xxxx...', '..xxxxxx..', '..xxxxxx..'];
const MILL_TURNED = ['.a......a.', '..aa..aa..', '...aaaa...', '....xx....', '....xx....', '...aaaa...', '..aaxxaa..', '.a.xxxx.a.', '..xxxxxx..', '..xxxxxx..'];
/** small figures, three pixels wide, for the numbers on the map */
const SMALL = ['###/#.#/#.#/#.#/###', '.#./##./.#./.#./###', '###/..#/###/#../###', '###/..#/###/..#/###', '#.#/#.#/###/..#/..#', '###/#../###/..#/###', '###/#../###/#.#/###', '###/..#/..#/..#/..#', '###/#.#/###/#.#/###', '###/#.#/###/..#/###'].map((s) => s.split('/'));

/** Pictures as bands of one colour: far fewer to draw than pixels. */
const bands = (rows) =>
  rows.flatMap((row, y) => {
    const out = [];
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '.') continue;
      const from = x;
      while (row[x + 1] === row[from]) x++;
      out.push({ x: from, y, w: x - from + 1, ch: row[from] });
    }
    return out;
  });
const known = new Map();
const banded = (rows) => known.get(rows) ?? known.set(rows, bands(rows)).get(rows);

/** Draw a picture; `color` says what each letter stands for, or null for nothing. */
function draw(g, rows, x, y, color, size = 1) {
  for (const b of banded(rows)) {
    const c = color(b.ch);
    if (c) g.fill(x + b.x * size, y + b.y * size, b.w * size, size, c);
  }
}

/** what lies on a sheet: no outlines, the left side lit and the right one in shade */
const sprite = (g, rows, x, y, tone) => draw(g, rows, x, y, (ch) => SHADES[ch] ?? (ch === 'd' ? tone.dark : tone.light));

/** The ground of the island, two pictures that differ in the water. */
const ground = typeof Image === 'undefined' ? [] : [0, 1].map((k) => Object.assign(new Image(), { src: `map-grass-${k}.png` }));

// ---- the frame being painted -------------------------------------------------------

let S = null; // the board's state
let accent = '#f00';
let dark = '#000';

/** the boat rides a slow swell */
const bob = () => (Math.floor(S.now / 0.45) % 2 === 0 ? 0 : 1);
const px = (g, x, y, w, h, c) => g.fill(x, y, w, h, c);

/** lettering in art pixels, one pixel of lettering per art pixel */
function text(g, str, x, y, color) {
  for (let n = 0; n < str.length; n++) if (GLYPHS[str[n]]) draw(g, GLYPHS[str[n]], x + n * 6, y, (ch) => (ch === '#' ? color : null));
}

/** A bar with fully rounded ends, in art pixels: a quarter circle cut in steps. */
function pill(g, x, y, w, h, c) {
  const r = Math.floor(h / 2);
  for (let j = 0; j < h; j++) {
    const d = Math.abs(j + 0.5 - h / 2); // how far this row is from the middle
    const inset = d > h / 2 - r ? rnd(r - Math.sqrt(r * r - (d - (h / 2 - r)) ** 2)) : 0;
    px(g, x + inset, y + j, w - 2 * inset, 1, c);
  }
}

function outline(g, x, y, w, h, c) {
  px(g, x, y, w, 1, c);
  px(g, x, y + h - 1, w, 1, c);
  px(g, x, y, 1, h, c);
  px(g, x + w - 1, y, 1, h, c);
}

/** Pixel triangle with its base at (x, y), pointing along (dx, dy). */
function tri(g, x, y, dx, dy, size, c) {
  for (let i = 0; i < size; i++) {
    const half = size - 1 - i;
    if (dx !== 0) px(g, x + dx * i - (dx < 0 ? 1 : 0), y - half - 0.5, 1, half * 2 + 1, c);
    else px(g, x - half - 0.5, y + dy * i - (dy < 0 ? 1 : 0), half * 2 + 1, 1, c);
  }
}

/** A pinwheel centred on a point and turned by an angle; `size` is art pixels per pinwheel pixel. */
function drawWheel(g, cx, cy, size, turn, blade, other) {
  draw(g.translate(cx, cy).rotate(turn), PINWHEEL, -5.5 * size, -5.5 * size, (ch) => (ch === 'a' ? blade : ch === 'x' ? other : null), size);
}

/** Draw the whole board. `g` has (0, 0) at the desk's corner. */
export function paint(g, state) {
  S = state;
  accent = S.palette.accent;
  dark = S.palette.dark;
  if (S.screen === 'title') drawCover(g.translate(S.view.x, S.view.y));
  else if (S.screen === 'map') drawMap(g);
  else drawLevel(g);
}

// ---- the cover: a sea in layered paper --------------------------------------------

/** a slow swing up and down, in whole pixels */
const slow = (t, period, far, late = 0) => rnd(Math.sin((t / period + late * 0.37) * 2 * Math.PI) * far);

/** 0...1 and a little over it on the way, like paper that springs open */
const spring = (p) => {
  const q = clamp01(p) - 1;
  return 1 + 2.2 * q ** 3 + 1.2 * q * q;
};

/** a sheet of sky with a torn upper edge */
function torn(g, y, color, shift) {
  px(g, -1, y + 3, S.view.w + 2, S.view.h - y, color);
  for (let x = -1; x <= S.view.w + 1; x++) {
    const k = (x + shift + 8) % 8;
    const top = k < 4 ? k : 7 - k;
    if (top < 3) px(g, x, y + top, 1, 3 - top, color);
  }
}

/** A strip of paper with a wavy edge, down to the foot of the screen. It slides, and rides up and down a little. */
function wave(g, t, top, color, edge, speed, shift) {
  const y = top + slow(t, 3.6, 1, shift);
  const slid = Math.floor(t * speed) + shift;
  px(g, -1, y, S.view.w + 2, S.view.h + 1 - y, color);
  const rise = (x) => {
    const k = (((x + slid) % 16) + 16) % 16;
    return k < 2 || k > 13 ? 0 : k < 4 || k > 11 ? 1 : k < 6 || k > 9 ? 2 : 3;
  };
  for (let x = -1; x <= S.view.w + 1; ) {
    const up = rise(x);
    const from = x;
    while (x <= S.view.w + 1 && rise(x) === up) x++;
    if (up) px(g, from, y - up, x - from, up, color);
    px(g, from, y - up, x - from, 1, edge);
  }
}

function drawCover(g) {
  const t = S.now - S.titleStart;
  const shut = S.titleClose == null ? null : S.now - S.titleClose;
  const { w, h } = S.view;
  const left = rnd((w - 100) / 2);
  // on a tap the sea rises, the boat on it, until it fills the screen
  const horizon = rnd(h * 0.5 - (shut == null ? 0 : (h * 0.5 + 60) * smooth((shut - 0.15) / 0.6)));
  px(g, -1, -1, w + 2, h + 2, '#ece6da');
  torn(g, horizon - 70 + slow(t, 11, 1.5), '#f5f1e7', 0);
  torn(g, horizon - 42 + slow(t, 9, 1.5, 2), WHITE, 4);
  // the sun, a round piece of paper with a fold down its middle, comes up
  const sun = horizon + 29 * (1 - smooth(t / 6));
  for (let d = -25; d < 6; d++) {
    const half = rnd(Math.sqrt(625 - (d + 0.5) ** 2));
    px(g, left + 58 - half, rnd(sun + d), half, 1, '#e2543d');
    px(g, left + 58, rnd(sun + d), half, 1, '#c94330');
  }
  wave(g, t, horizon + 3, '#d5d9de', WHITE, 2, 0);
  // leaf island, in ink as the sea is
  const up = spring((t - 0.6) / 0.8) * (1 - (shut == null ? 0 : smooth(shut / 0.35)));
  if (up > 0.01) {
    const ink = { w: WHITE, o: '#e0e2e5', b: '#b9c0cc', a: '#7f8dad', d: '#46598a', x: LINE };
    const x = left + 4;
    const y = rnd(horizon + 13 + 44 * (1 - up));
    px(g, x + 2, y - 2, 22, 1, WHITE);
    px(g, x + 1, y - 1, 24, 1, WHITE);
    px(g, x, y, 13, 6, ink.a);
    px(g, x + 13, y, 13, 6, ink.d);
    draw(g, PICTURES.cottage[0], x + 5, y - 18, (ch) => ink[ch]);
    draw(g, PICTURES.tree[Math.floor(t / 0.8) % 2], x - 1, y - 11, (ch) => ink[ch]);
  }
  wave(g, t, horizon + 15, '#bcc2cd', '#d5d9de', -3, 7);
  drawCoverBoat(g, left + 50, horizon + 8 + slow(t, 3.2, 1.6, 1));
  wave(g, t, horizon + 32, '#939fb8', '#bcc2cd', 5, 3);
  wave(g, t, horizon + 49, '#586a95', '#939fb8', -7, 11);
  wave(g, t, horizon + 84, '#415280', '#586a95', 6, 5);
  // the name in folded letters: they fold up one after the other, and down again as the cover closes
  const foot = Math.max(rnd(h * 0.5) - 56, 42);
  LETTERS.forEach((letter, n) => {
    const rise = spring((t - 0.15 - n * 0.13) / 0.5) * (1 - (shut == null ? 0 : smooth((shut - n * 0.04) / 0.2)));
    if (rise > 0.01) draw(g.translate(left + 12 + n * 20, foot).scale(1, rise), letter, 0, -letter.length, (ch) => (ch === 'a' ? BOAT.light : BOAT.dark));
  });
  if (shut != null || t <= 0.7) return;
  // the choices lie on the water in front: the first a button, the second only its word
  const x = rnd(w / 2) - 45;
  S.titleOptions.forEach((word, n) => {
    const y = rnd(h * 0.5) + titleStrip(n);
    const warn = n === 1 && S.titleWarn;
    const full = n === 0 || warn;
    if (full) {
      pill(g, x + 11, y + 2, 72, STRIP_H, '#33416b');
      pill(g, x + 9, y, 72, STRIP_H, warn ? accent : WHITE);
    }
    const str = word.toUpperCase();
    text(g, str, x + rnd((90 - textWidth(str.length)) / 2), y + (STRIP_H - HEIGHT) / 2, full ? LINE : WHITE);
  });
}

/** The boat, large, of white paper: two lit sides and two in shade. */
function drawCoverBoat(g, x, y) {
  for (let j = 0; j < 16; j++) {
    px(g, x - j - 1, y + j, j + 1, 1, WHITE);
    px(g, x, y + j, j + 1, 1, '#d3d8df');
    if (j > 6) px(g, x, y + j, j - 6, 1, '#e6e8ea');
  }
  for (let j = 0; j < 13; j++) {
    const half = 22 - j;
    const point = 9 - j * 2;
    px(g, x - half, y + 15 + j, half, 1, '#f3f1ea');
    px(g, x, y + 15 + j, half, 1, '#b5bdca');
    if (point <= 0) continue; // its two points, turned out
    px(g, x - half, y + 15 + j, point, 1, WHITE);
    px(g, x + half - point, y + 15 + j, point, 1, '#d3d8df');
  }
}

// ---- the map ------------------------------------------------------------------------

/** the island's tones, as the scenery has them */
const shade = (ch) => (ch === 'w' ? WHITE : ch === 'o' ? island.pale : ch === 'b' ? island.road : ch === 'a' ? accent : ch === 'd' ? island.deep : dark);

/** A round of pixels with a line round it. `rim` and `face` say how far each row of the whole and of its inside is drawn in. */
function drawRound(g, x, y, rim, face, line, fill) {
  rim.forEach((out, j) => {
    if (j === 0 || j > face.length) return px(g, x + out, y + j, rim.length - 2 * out, 1, line);
    const into = face[j - 1] + 1;
    if (fill) px(g, x + into, y + j, rim.length - 2 * into, 1, fill);
    px(g, x + out, y + j, into - out, 1, line);
    px(g, x + rim.length - into, y + j, into - out, 1, line);
  });
}

/** A level on the map, round with its number: white to solve, the island's colour once solved, faint while it is shut. */
function drawStop(g, number, solved, shut, x, y) {
  const line = shut ? fade(dark, 0.5) : dark;
  drawRound(g, x, y, [3, 2, 1, 0, 0, 0, 0, 0, 1, 2, 3], [2, 1, 0, 0, 0, 0, 0, 1, 2], line, shut ? fade(WHITE, 0.45) : solved ? accent : WHITE);
  const digits = String(number);
  [...digits].forEach((d, n) => draw(g, SMALL[d], x + (digits.length > 1 ? 2 : 4) + n * 4, y + 3, (ch) => (ch === '#' ? line : null)));
}

/** A round line one pixel thick. */
function circle(g, cx, cy, r, color) {
  const half = (j) => (r > Math.abs(j) ? rnd(Math.sqrt(r * r - j * j)) : 0);
  for (let k = -r; k < r; k++) {
    const out = half(k + 0.5);
    if (out <= 0) continue;
    // as wide as it takes to meet the line next to it, so that it does not break up where it runs flat
    const wide = Math.max(1, out - half(Math.abs(k + 0.5) + 1));
    px(g, cx - out, cy + k, wide, 1, color);
    px(g, cx + out - wide, cy + k, wide, 1, color);
  }
}

/** Two rings of the island's colour running out from a tile: something there has just come to life. */
function rings(g, x, y, since) {
  if (since < 0 || since >= 1.2) return;
  for (let ring = 0; ring < 2; ring++) {
    const age = since - ring * 0.3;
    if (age >= 0 && age < 0.7) circle(g, x + 5, y + 5, 5 + Math.floor(1 + age * 14), fade(accent, 1 - age / 0.7));
  }
}

function drawMap(ctx) {
  const see = S.mapWindow;
  const open = clamp01((S.now - S.mapOpened) / 0.45);
  // it unfolds from above
  const g = open < 1 ? ctx.clip(see.x, see.y, see.w, rnd(see.h * (1 - (1 - open) ** 3))) : ctx;
  const picture = ground[Math.floor(S.now / 0.7) % 2];
  if (picture?.complete && picture.naturalWidth) g.image(picture, -5, -5, island.w * T + T, island.h * T + T);

  // The windmill stands near the last level. It is still, and pale, until every level here has its three pinwheels. Then
  // it is seen starting: a quick whirl that settles, with rings of the island's colour running out from it.
  const [mx, my] = island.mill.map((v) => v * T);
  const since = S.millStart == null ? null : S.now - S.millStart;
  const done = S.stars.every((n) => n === 3) && (since ?? 0) >= 0;
  const beat = since != null && since < 1.2 ? 0.05 + 0.09 * Math.max(0, since) : 0.16;
  draw(g, PICTURES.windmill[done && Math.floor(S.now / beat) % 2 === 1 ? 1 : 0], mx, my, (ch) => shade(done ? ch : ch === 'a' ? 'b' : ch === 'd' ? 'o' : ch));
  if (since != null) rings(g, mx + 5, my + 5, since);

  drawAlive(g);
  // a road shows once it is open: a band where one has been, stones where it leads to something new
  const { nodes } = island;
  const fresh = (i) => nodes[i].kind === 'level' && S.reach[i] && S.stars[nodes[i].level] === 0;
  for (const e of island.edges) {
    if (!S.reach[e.a] || !S.reach[e.b]) continue;
    const isNew = fresh(e.a) || fresh(e.b);
    for (let k = 0; k + 1 < e.pts.length; k++) {
      const x = e.pts[k].x * T;
      const y = e.pts[k].y * T;
      const dx = e.pts[k + 1].x - e.pts[k].x;
      const dy = e.pts[k + 1].y - e.pts[k].y;
      if (isNew) for (const t of [2.5, 7.5]) px(g, Math.floor(x + dx * t + 3.5), Math.floor(y + dy * t + 3.5), 3, 3, island.deep);
      else px(g, Math.min(x, x + dx * T) + 3, Math.min(y, y + dy * T) + 3, 4 + Math.abs(dx) * T, 4 + Math.abs(dy) * T, island.road);
    }
  }
  drawWake(g);

  nodes.forEach((node, i) => {
    const x = node.x * T;
    const y = node.y * T;
    if (!S.mapWalking && node.x === S.mapTile.x && node.y === S.mapTile.y) return; // the boat lies here
    if (node.kind === 'entry') return; // the way out to sea: the demo stays on this island
    if (node.kind === 'level') {
      // where the road forks, the levels to choose from stir
      const up = !S.mapWalking && S.ways.includes(i) && Math.sin(S.now * 4) > 0 ? 1 : 0;
      if (up) px(g, x + 3, y + 10, 5, 1, fade(dark, 0.25));
      return drawStop(g, node.level + 1, S.stars[node.level] > 0, !S.reach[i], x, y - up);
    }
    // the binoculars: once enough pinwheels are won they stand on white, as an open level does
    if (S.glassOpen) drawRound(g, x - 4, y - 4, [6, 4, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 2, 3, 4, 6], [5, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 2, 3, 5], dark, WHITE);
    draw(g, LOOKOUT, x - 2, y - 2, (ch) => (ch === 'a' ? (S.glassOpen ? accent : island.pale) : dark));
    if (S.glassStart != null) rings(g, x, y, S.now - S.glassStart);
  });
  if (S.startCalls) rings(g, rnd(S.mapPlayer.x * T), rnd(S.mapPlayer.y * T), Math.max(-1, S.now - S.mapOpened - 1) % 2.4);
  // the boat: under way it rocks quickly, at rest it rides the swell
  const rock = S.mapWalking ? (Math.floor(S.now / 0.09) % 2 === 0 ? -1 : 0) : bob();
  draw(g, PAPER_BOAT, rnd(S.mapPlayer.x * T) - 2, rnd(S.mapPlayer.y * T) + rock, (ch) => BOAT_PAPER[ch] ?? dark);
  drawMapFrame(ctx);
}

/** Over the map, above and below what is in sight of it: strips of paper, the level's name and its three pinwheels. */
function drawMapFrame(g) {
  const { x, y, w, h } = S.mapWindow;
  const mid = x + w / 2;
  const strip = (edge, shift, up, high, color) => {
    const at = (k) => rnd(edge) + rnd(high * Math.sin((k + shift) * 0.16));
    for (let k = 0; k <= w + 1; ) {
      const top = at(k);
      const from = k;
      while (k <= w + 1 && at(k) === top) k++;
      px(g, x + from, up ? top - 400 : top, k - from, 400, color);
    }
  };
  // the wave is counted from the middle, so that it looks the same in a window of any width
  const shift = 45 - Math.floor(w / 2);
  strip(y, shift + 9, true, 3, island.pale);
  strip(y + h, shift, false, 3, island.pale);
  strip(y + h + 22, shift + 17, false, 2, fade(island.road, 0.7));
  const name = S.mapTitle.toUpperCase();
  text(g, name, rnd(mid - textWidth(name.length) / 2), rnd(y) - 13, dark);
  const stop = island.nodes.findIndex((n) => n.x === S.mapTile.x && n.y === S.mapTile.y);
  if (S.mapWalking || island.nodes[stop]?.kind !== 'level') return;
  for (let k = 0; k < 3; k++) {
    const won = k < S.stars[island.nodes[stop].level];
    const pale = fade(dark, 0.18);
    drawWheel(g, mid + (k - 1) * 11, y + h + 8.5, 0.65, won ? S.now * 1.2 : 0, won ? island.deep : pale, won ? WHITE : pale);
  }
}

/** Everything on the map that lives: each thing has its own small way of moving, and its own time for it. */
function drawAlive(g) {
  const see = S.mapWindow;
  for (const [name, x, y] of island.alive) {
    if (y < see.y - 60 || y > see.y + see.h + 30) continue;
    // seconds, begun at another moment for each thing, so that they do not move in step
    const t = S.now + ((x * 7 + y * 13) % 97) * 0.31;
    const show = (frame) => draw(g, PICTURES[name][frame], x, y, shade);
    if (name === 'flower') {
      show(Math.floor(t / 0.45) % 2); // small pinwheels, turning
      if ((x / 10 + Math.floor(y / 10)) % 2 === 0) {
        // and a butterfly about every other one
        const a = (t * 2 * Math.PI) / 7;
        draw(g, PICTURES.butterfly[Math.floor(t / 0.14) % 2], x + 2 + rnd(Math.cos(a) * 7), y - 1 + rnd(Math.sin(a * 2) * 4), shade);
      }
    } else if (name === 'cottage') {
      show(0);
      for (let k = 0; k < 4; k++) {
        // smoke, scrap by scrap
        const a = ((t % 3.2) - k * 0.55) / 1.5;
        if (a <= 0 || a >= 1) continue;
        const across = ((k % 3) - 1) * a * 2;
        const long = Math.hypot(5, 13);
        const size = a < 0.15 || a > 0.8 ? 1 : 2;
        px(g, rnd(x + 9 + 5 * a + (13 / long) * across), rnd(y + 1 - 13 * a + (5 / long) * across), size, size, shade(k % 2 ? 'a' : 'b'));
      }
    } else {
      // a breeze runs over the island from the left, and the trees lean one after the other
      const gust = (S.now - x * 0.012 - y * 0.004) % 4.5;
      show(gust < 0.35 || (gust > 0.7 && gust < 0.95) ? 1 : 0);
    }
  }
}

/** The water behind the boat: two lines that run apart, break up and settle. */
function drawWake(g) {
  for (const w of S.wake) {
    const age = (S.now - w.start) / WAKE_TIME;
    const whole = Math.floor((w.x + w.y) * 2.5) % 2 === 0;
    if (age < 0 || age >= (whole ? 1 : 0.55)) continue;
    const apart = 2 + 3 * age;
    const size = age < 0.75 ? 2 : 1;
    for (const side of [-1, 1]) px(g, rnd(w.x * T + 5 - w.dy * apart * side - size / 2), rnd(w.y * T + 5 + w.dx * apart * side - size / 2), size, size, WHITE);
  }
}

/**
 * The line under the map: a dash for each of the island's pinwheels, those won in white, and a boat that sails along with
 * them. The binoculars hang where enough are won to open them; at the end stands the windmill. In device pixels.
 */
export function paintJourney(ctx, state, x, y, w, h, scale) {
  S = state;
  accent = S.palette.accent;
  dark = S.palette.dark;
  const g = new G(ctx, [1, 0, 0, 1, x, y]);
  const total = S.stars.length * 3;
  const u = Math.max(1, Math.round(2.4 * scale));
  const art = 10 * u;
  const half = art / 2;
  const pitch = Math.floor((w - half - art - 3 * u - half) / total);
  const left = Math.round((w - (half + total * pitch + half + 3 * u + art)) / 2) + half;
  const water = Math.round(h / 2);
  const pale = fade(dark, 0.25);
  for (let k = 0; k < total; k++) px(g, left + k * pitch, water, Math.round(pitch * 0.66), u, k < Math.floor(S.sailed) ? WHITE : pale);
  draw(g, GLASS, Math.round(left + island.glassAt * pitch - half), water + u, (ch) => (!S.glassOpen ? pale : ch === 'a' ? WHITE : dark), u);
  // the windmill turns here when it turns on the map
  const done = S.sailed >= total && (S.millStart == null || S.now >= S.millStart);
  draw(g, done && Math.floor(S.now / 0.16) % 2 === 1 ? MILL_TURNED : MILL, left + total * pitch + half + 3 * u, water + u - art, (ch) => (!done ? pale : ch === 'a' ? WHITE : dark), u);
  const sailing = S.sailed !== Math.round(S.sailed);
  draw(g, PLAYER, Math.round(left + S.sailed * pitch - half), water - 9 * u + (sailing ? 0 : bob() * u), (ch) => (ch === 'a' ? island.pale : ch === 'x' ? WHITE : dark), u);
}

// ---- element cards ------------------------------------------------------------------

const demos = new Map();

/** what a demo film plays: the sheet before, after, and the way the boat then goes */
function demoOf(el) {
  if (demos.has(el.id)) return demos.get(el.id);
  const s0 = parseLevel([el.demo.rows]);
  const s1 = fold(s0, el.demo.dir);
  const path = [];
  for (let cur = s1; !isWon(cur); ) {
    const gx = cur.cells[cur.py].findIndex((c) => c.t === 'G');
    cur = gx < 0 ? null : move(cur, gx > cur.px ? 'right' : 'left');
    if (!cur) break;
    path.push([cur.ox + cur.px, cur.oy + cur.py]);
  }
  const d = { s0, s1, path };
  demos.set(el.id, d);
  return d;
}

/**
 * The little film on an element's card, looping: the sheet lies there, a side is folded over the boat (after a fold that
 * will not go, if the element is about that), and the boat goes on to the flag. It is played with the game's own rules.
 */
export function paintDemo(g, state, el, time) {
  S = state;
  accent = S.palette.accent;
  dark = S.palette.dark;
  const { s0, s1, path } = demoOf(el);
  const wait = 0.8;
  const tryFor = el.demo.refused ? 1 : 0;
  const foldFor = 0.9;
  const pause = 0.35;
  const stepFor = 0.22;
  let t = time % (wait + tryFor + foldFor + pause + stepFor * path.length + 1.5);
  let boat = [s0.ox + s0.px, s0.oy + s0.py];
  if (t < wait) drawLying(g, s0);
  else if (t < wait + tryFor) {
    // it lifts a little and falls back: that side is held
    const p = (t - wait) / tryFor;
    drawFolding(g, s0, el.demo.refused, 1 - 0.35 * Math.sin(Math.PI * p) * (1 + 0.15 * Math.sin(p * 40)));
  } else if (t < wait + tryFor + foldFor) {
    drawFolding(g, s0, el.demo.dir, Math.cos(Math.PI * smooth((t - wait - tryFor) / foldFor)));
    drawCreases(g, s0, [el.demo.dir], false);
  } else {
    drawLying(g, s1);
    t -= wait + tryFor + foldFor + pause;
    if (t > 0 && path.length) boat = path[Math.min(path.length - 1, Math.floor(t / stepFor))];
  }
  sprite(g, SMALL_BOAT, boat[0] * T, boat[1] * T + (Math.floor(time / 0.45) % 2), BOAT);
}

// ---- levels ---------------------------------------------------------------------------

/** the whole of a sheet as columns and rows, or one side of it */
const all = (s) => [0, s.w, 0, s.h];
const bounds = (s, [xa, xb, ya, yb]) => [(s.ox + xa) * T, (s.oy + ya) * T, (xb - xa) * T, (yb - ya) * T];

/** The paper of a sheet, or of a part of it, without its holes. A part keeps the sheet's own rounded corners. */
function fillPaper(g, s, part, color) {
  const r = g.round(...bounds(s, all(s)));
  for (let y = part[2]; y < part[3]; y++) {
    for (let x = part[0]; x < part[1]; x++) if (s.cells[y][x].t !== ' ') px(r, (s.ox + x) * T, (s.oy + y) * T, T, T, color);
  }
}

/** The sheet floats over the desk and throws a hard shadow, like the buttons. */
const drawShadow = (g, s, part) => fillPaper(g, s, part, island.deep);

/** Through a hole one sees the desk. Where one lies at the edge a dotted line goes on round it, or the sheet would seem to fall apart. */
function drawGaps(g, s, part) {
  const line = fade(island.deep, 0.5);
  const r = g.round(...bounds(s, all(s)));
  for (let y = part[2]; y < part[3]; y++) {
    for (let x = part[0]; x < part[1]; x++) {
      if (s.cells[y][x].t !== ' ') continue;
      const x0 = (s.ox + x) * T;
      const y0 = (s.oy + y) * T;
      for (let k = 0; k < T; k += 2) {
        if (y === 0) px(r, x0 + k, y0, 1, 1, line);
        if (y === s.h - 1) px(r, x0 + k, y0 + T - 1, 1, 1, line);
        if (x === 0) px(r, x0, y0 + k, 1, 1, line);
        if (x === s.w - 1) px(r, x0 + T - 1, y0 + k, 1, 1, line);
      }
      if (x > 0 && y > 0) px(r, x0, y0, 1, 1, line);
    }
  }
}

function drawSheet(g, s, part, gaps = true) {
  if (gaps) drawGaps(g, s, part);
  const r = g.round(...bounds(s, all(s)));
  for (let y = part[2]; y < part[3]; y++) for (let x = part[0]; x < part[1]; x++) drawTile(r, s.cells[y][x].t, (s.ox + x) * T, (s.oy + y) * T);
}

/** The whole sheet, floating flat over the desk. */
function drawLying(g, s) {
  drawShadow(g.translate(2, 2), s, all(s));
  drawSheet(g, s, all(s));
}

function drawTile(g, t, x0, y0) {
  if (t === ' ') return;
  if (t === '#') {
    // a mountain: a folded point, each of its four sides in its own shade
    for (let j = 0; j < T; j++) {
      for (let i = 0; i < T; ) {
        const side = (k) => (k + j < 9 ? (k > j ? 0 : 1) : k > j ? 2 : 3);
        const from = i;
        while (i < T && side(i) === side(from)) i++;
        px(g, x0 + from, y0 + j, i - from, 1, SIDES[side(from)]);
      }
    }
    return;
  }
  px(g, x0, y0, T, T, WHITE);
  px(g, x0, y0, 1, 1, DOT); // dotted, like a notebook: so tiles can be counted
  if (t === 'G') sprite(g, FLAG, x0, y0, GOAL);
  if (t === 'o') sprite(g, PIN_HEAD, x0, y0);
}

/** where a turning side is at a given time; it swings at an even pace, easing in and out */
export function animTurn(a, now) {
  const a0 = Math.acos(a.from0);
  return Math.cos(a0 + (Math.acos(a.to) - a0) * smooth((now - a.start) / a.duration));
}

/** The side turns over across the crease while everything else, the boat included, stays exactly where it is. */
function drawFolding(ctx, s, dir, turn) {
  const f = Math.abs(turn) < 0.002 ? 0.002 : turn; // 1 lying flat, -1 folded over
  const { vertical, line } = creaseFor(s, dir);
  const first = dir === 'left' || dir === 'up'; // the side that turns is the low-index part
  const end = vertical ? s.w : s.h;
  const low = vertical ? [0, line, 0, s.h] : [0, s.w, 0, line];
  const high = vertical ? [line, end, 0, s.h] : [0, s.w, line, end];
  const flap = first ? low : high;
  const still = first ? high : low;
  const k = ((vertical ? s.ox : s.oy) + line) * T;
  const turned = (g) => (vertical ? g.turn(k, 0, f, 1) : g.turn(0, k, 1, f));
  // the shadows of both sides, on the desk under everything
  const under = ctx.translate(2, 2);
  drawShadow(under, s, still);
  drawShadow(turned(under), s, flap);
  const g = turned(ctx);
  drawGaps(g, s, flap); // one can see through them, so they go beneath the paper that lies still
  drawSheet(ctx, s, still);
  // where it will land: a frame, open on the side of the crease, which has its own line
  const size = (first ? line : end - line) * T;
  const at = k - (first ? 0 : size);
  const [x, y, w, h] = vertical ? [at, s.oy * T, size, s.h * T] : [s.ox * T, at, s.w * T, size];
  const folds = !fold(s, dir).error;
  if (!folds || dir !== 'down') px(ctx, x, y + h - 1, w, 1, accent);
  if (!folds || dir !== 'up') px(ctx, x, y, w, 1, accent);
  if (!folds || dir !== 'right') px(ctx, x + w - 1, y, 1, h, accent);
  if (!folds || dir !== 'left') px(ctx, x, y, 1, h, accent);
  drawSheet(g, s, flap, false);
  fillPaper(g, s, flap, fade(LINE, 0.45 * (1 - Math.abs(f))));
}

function drawCreases(g, s, dirs, arrows = true) {
  const pulse = rnd(Math.sin(S.now / 0.16));
  for (const dir of dirs) {
    if (fold(s, dir).error) continue;
    const { vertical, line } = creaseFor(s, dir);
    // dashed crease, overshooting the sheet a little so it reads against the desk
    for (let i = 0; i < (vertical ? s.h : s.w) * T + 8; i += 4) {
      if (vertical) px(g, (s.ox + line) * T - 1, s.oy * T - 4 + i, 2, 2, accent);
      else px(g, s.ox * T - 4 + i, (s.oy + line) * T - 1, 2, 2, accent);
    }
    if (!arrows) continue;
    // arrow from the side that will move, pointing over the crease at the boat
    const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
    const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
    const cx = (s.ox + s.px) * T + 5 + dx * (13 + pulse);
    const cy = (s.oy + s.py) * T + 5 + dy * (13 + pulse);
    tri(g, cx + dx, cy + dy, -dx, -dy, 5, LINE);
    tri(g, cx, cy, -dx, -dy, 3, accent);
  }
}

/** The sheet folded down the middle: the left half lies flat, the right half stands at `c`. */
function drawHalved(ctx, s, c) {
  const [x0, y0, w, h] = bounds(s, all(s));
  const mid = x0 + Math.floor(w / 2);
  const right = x0 + w - mid;
  drawShadow(ctx.translate(2, 2).clip(x0, y0, mid - x0 + Math.max(0, right * c), h), s, all(s)); // as wide as it lies open
  drawSheet(ctx.clip(x0, y0, mid - x0, h), s, all(s));
  if (c > 0) return drawSheet(ctx.turn(mid, 0, c, 1).clip(mid, y0, right, h), s, all(s));
  const fw = rnd(right * -c);
  px(ctx, mid - fw, y0, fw, h, WHITE);
  px(ctx, mid - fw, y0, 1, h, LINE);
}

function drawLevel(ctx) {
  const s = S.sheet;
  if (S.levelClose != null) {
    // leaving: the sheet folds in half, then in half again, and is gone
    const t = S.now - S.levelClose;
    if (t < 0.24) return drawHalved(ctx, s, Math.cos((Math.PI * t) / 0.24));
    const [x0, y0, W, h] = bounds(s, all(s));
    const w = Math.floor(W / 2);
    const top = Math.floor(h / 2);
    const c = Math.cos(Math.PI * Math.min(1, (t - 0.24) / 0.18));
    const fh = rnd((h - top) * Math.abs(c));
    px(ctx, x0, y0, w, top, WHITE);
    px(ctx, x0, c > 0 ? y0 + top : y0 + top - fh, w, fh, WHITE);
    px(ctx, x0, c > 0 ? y0 + top + fh - 1 : y0 + top - fh, w, 1, LINE);
    return;
  }
  const opening = (S.now - S.levelOpened) / 0.4;
  if (opening < 1) return drawHalved(ctx, s, -Math.cos(Math.PI * (1 - (1 - opening) ** 2))); // arriving: it lies folded in half and opens

  if (S.anim) {
    drawFolding(ctx, S.anim.from, S.anim.dir, animTurn(S.anim, S.now));
    drawCreases(ctx, S.anim.from, [S.anim.dir], false);
  } else if (S.drag) {
    drawFolding(ctx, s, S.drag.dir, S.drag.turn); // the side follows the finger
    drawCreases(ctx, s, S.creases, false); // and the line it turns on stays
  } else {
    drawLying(ctx, s);
    drawCreases(ctx, s, S.creases);
    if (S.guideTile && Math.floor(S.now / 0.35) % 2 === 0) {
      // the walkthrough, or a hint, points at a tile
      const x = (s.ox + S.guideTile.x) * T;
      const y = (s.oy + S.guideTile.y) * T;
      outline(ctx, x - 1, y - 1, T + 2, T + 2, accent);
      outline(ctx, x - 2, y - 2, T + 4, T + 4, accent);
    }
    drawCovered(ctx);
  }
  if (S.refused) {
    const held = S.anim ? [S.anim.from, S.anim.dir, animTurn(S.anim, S.now)] : S.drag ? [s, S.drag.dir, S.drag.turn] : null;
    if (held) drawStrain(ctx, ...held);
  }
  let x = rnd(S.player.x * T);
  let y = rnd(S.player.y * T);
  const k = S.knock;
  const t = k && !S.anim && !S.drag ? S.now - k.at : -1;
  if (t >= 0 && t < KNOCK_TIME) {
    // it tries to get up on what is in the way, halfway, and slips back off; the thing itself lights up twice
    if (t < 0.5) {
      const up = Math.min(1, t / 0.14);
      const down = Math.max(0, (t - 0.2) / 0.3);
      const lunge = rnd(5 * (up * (2 - up) - down * down * (3 - 2 * down)));
      x += k.dx * lunge;
      y += k.dy * lunge;
    }
    if (t > 0.08 && Math.floor((t - 0.08) / 0.13) % 2 === 0) {
      outline(ctx, k.x * T - 1, k.y * T - 1, T + 2, T + 2, accent);
      outline(ctx, k.x * T, k.y * T, T, T, WHITE);
      outline(ctx, k.x * T + 1, k.y * T + 1, T - 2, T - 2, accent);
    }
  }
  if (S.anim || S.drag) outline(ctx, x - 1, y - 1, T + 2, T + 2, accent); // "you are here"
  sprite(ctx, SMALL_BOAT, x, y + (S.won ? rnd(Math.sin(S.now / 0.12)) : bob()), BOAT);
}

/**
 * A side that will not fold is being pulled: the paper lifts, but each pin on it stays stuck in the desk and is stretched
 * out between its place and the paper, taut and trembling, until the side is let go and it snaps back.
 */
function drawStrain(ctx, s, dir, turn) {
  if (1 - turn <= 0.01) return;
  const { vertical, line } = creaseFor(s, dir);
  const first = dir === 'left' || dir === 'up';
  const crease = ((vertical ? s.ox : s.oy) + line) * T;
  const tremble = Math.floor(S.now / 0.05) % 2;
  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      const v = vertical ? x : y;
      if (s.cells[y][x].t !== 'o' || (first ? v >= line : v < line)) continue;
      // where the pin is stuck, and where its spot on the paper has got to
      const ox = (s.ox + x) * T + 5;
      const oy = (s.oy + y) * T + 5;
      const mx = vertical ? crease + (ox - crease) * turn : ox;
      const my = vertical ? oy : crease + (oy - crease) * turn;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(mx - ox), Math.abs(my - oy))));
      for (let i = 0; i <= steps; i++) {
        const wob = i === Math.floor(steps / 2) ? tremble : 0;
        px(ctx, rnd(ox + ((mx - ox) * i) / steps) - 1 + (vertical ? 0 : wob), rnd(oy + ((my - oy) * i) / steps) - 1 + (vertical ? wob : 0), 2, 2, PIN);
      }
      sprite(ctx, PIN_HEAD, ox - 5, oy - 5); // the head, where it holds the desk
    }
  }
}

/** What a fold has covered is seen to go: a mountain or a hole closes in on its middle; the flag folds itself small. */
function drawCovered(ctx) {
  const t = S.now - S.landed;
  if (t < 0) return;
  for (const c of S.covered) {
    const r = Math.ceil(5 * (1 - smooth((t - 0.05) / 0.4)));
    if (r <= 0) continue;
    const x0 = c.x * T;
    const y0 = c.y * T;
    if (c.t === ' ') px(ctx, x0 + 5 - r, y0 + 5 - r, 2 * r, 2 * r, island.pale);
    else drawTile(ctx.clip(x0 + 5 - r, y0 + 5 - r, 2 * r, 2 * r), c.t, x0, y0);
  }
  if (!S.gone || t >= GONE_TIME) return;
  // the flag shows through once more, folds in half and in half again, and is gone in a few scraps, while a ring closes in on it
  const cx = S.gone.x * T + 5;
  const cy = S.gone.y * T + 5;
  const ease = (from, to) => smooth((t - from) / (to - from));
  if (t < 0.76) {
    const last = 1 - ease(0.62, 0.76);
    const g = ctx.translate(cx, cy).scale(Math.max(0.01, (1 - 0.5 * ease(0.24, 0.4)) * last), Math.max(0.01, (1 - 0.5 * ease(0.44, 0.6)) * last));
    sprite(g, FLAG, -5, -5, GOAL);
  }
  if (t > 0.1 && t < 0.62) {
    const r = 10 - rnd(6 * ease(0.1, 0.62));
    outline(ctx, cx - r, cy - r, r * 2, r * 2, GOAL.light);
  }
  if (t > 0.7) {
    const a = (t - 0.7) / 0.25;
    for (let k = 0; k < 6; k++) {
      const angle = (k * Math.PI) / 3 + 0.3;
      const far = 1 + 5 * a * (2 - a);
      px(ctx, rnd(cx + Math.cos(angle) * far), rnd(cy + Math.sin(angle) * far), 1, 1, k % 2 ? LINE : GOAL.light);
    }
  }
}

