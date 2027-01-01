// All of the game's state and flow, with no drawing in it. Mirrors Game.swift in the iPhone app, for its first
// island: the same rules for what is open, the same timings, the same words.
import { wayOn } from './hint.js';
import { DIRS, at, canWalk, creaseFor, fold, isWon, move, parseLevel, reachable } from './logic.js';
import { GONE_TIME, KNOCK_TIME, STRIP_H, T, WAKE_TIME, animTurn, titleStrip } from './painter.js';
import { ELEMENTS, appears, elementById } from './tutorial.js';
import { COVER, island, levels, neighbours, nodeOf, roadBetween } from './worlds.js';

const FOLD_TIME = 0.52;
const STEP_TIME = 0.07;
const UNSOLVED = -1;
/** how long a level's sheet takes to unfold, and to fold away */
const OPEN_TIME = 0.4;
const CLOSE_TIME = 0.42;
/** how far round a side comes before what is on it touches the boat */
const TOUCH_TURN = -0.55;
/** a finger that goes this far, in points, is no longer tapping */
const SWIPE = 24;
/** after this long, or this many new starts, the game says once that there is help */
const PATIENCE = { seconds: 120, resets: 3 };
const DIR_NAMES = Object.keys(DIRS); // left, right, up, down
const LAST = levels.length - 1;

export const clock = () => performance.now() / 1000;
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

// ---- saving: localStorage where it is allowed, memory where it is not (an iframe, private mode) ----

const memory = new Map();
const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw != null) {
        const v = JSON.parse(raw);
        // a value of another kind (the first web version kept some of these keys differently) does not count
        return fallback == null || typeof v === typeof fallback ? v : fallback;
      }
    } catch {}
    return memory.has(key) ? memory.get(key) : fallback;
  },
  set(key, value) {
    memory.set(key, value);
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
  remove(key) {
    memory.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {}
  },
};
const list = (key) => {
  const v = store.get(key, []);
  return Array.isArray(v) ? v : [];
};

export class Game {
  constructor(music) {
    this.music = music;
    this.canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
    this.musicOn = store.get('fold.music', true) !== false;
    this.soundOn = store.get('fold.sound', true) !== false;
    this.hapticsOn = store.get('fold.haptics', true) !== false;
    // kept by level name, so scores stay with their level when the order changes
    const scores = store.get('fold.scores', {}) || {};
    this.best = levels.map((l) => (Number.isInteger(scores[l.name]) ? scores[l.name] : UNSOLVED));
    this.seen = new Set(list('fold.seen'));
    this.hinted = new Set(list('fold.hinted'));
    /** the windmill has been seen starting to turn, and the view through the binoculars has been taken */
    this.millShown = list('fold.mills').includes(0);
    this.looked = store.get('fold.looked', false) === true;

    /** what the board is drawn on: its size in points, the column in its middle that everything has to fit in, device pixels per point, and how large the interface is */
    this.desk = { w: 393, column: 393, h: 852, scale: 2, u: 1 };
    this.cam = { x: 0, y: 0 }; // the middle of the view, in tiles
    this.zoom = 1;
    this.screen = 'title';
    this.menuOpen = false;
    this.helpOpen = false;
    this.appActive = true;
    this.notice = null; // a popup: { title, text }
    this.noticeGone = 0; // when the last one was put away: the tap that did it is not a tap on the board
    this.shake = 0;
    this.now = clock();
    this.lastTick = 0;
    this.press_ = null; // a finger on the board: { layout, start, began, far, chosen, dir, reach }

    this.titleStart = clock();
    this.titleClose = null;
    this.eraseAsked = false;

    this.mapNode = 1;
    this.mapTile = { x: 0, y: 0 };
    this.mapDraw = { x: 0, y: 0 };
    this.mapWalk = [];
    this.mapOpened = 0;
    this.mapLook = null; // where the player has pulled the map to
    this.mapHeld = { x: 0, y: 0 };
    this.mapScrolls = false;
    this.camFresh = false;
    this.wake = [];
    this.wakeAt = { x: 0, y: 0 };
    this.sailed = this.wheels; // how far the boat on the line under the map has come
    this.glassNews = false; // the binoculars have just been opened, and it is still to be shown
    this.glassStart = null;
    this.glassAsked = false;
    this.endDue = false;
    this.millStart = null;
    this.millRang = false;
    this.sailOn = null; // "next" was pressed: the boat sails to this level over the map and goes in
    this.sailStarted = false;
    this.sailLanded = null;
    this.goingOn = null;

    const start = store.get('fold.level', 0);
    this.load(Number.isInteger(start) && this.hasProgress ? clamp(start, 0, LAST) : 0);
    this.place(nodeOf(this.levelIndex));
    this.syncSound();
  }

  // ---- the phone's little taps and buzzes, where the browser has them ----

  vibrate(pattern) {
    if (!this.canVibrate || !this.hapticsOn) return;
    try {
      navigator.vibrate(pattern);
    } catch {}
  }
  tap() {
    this.vibrate(12);
  }
  light() {
    this.vibrate(6);
  }
  buzz(kind) {
    this.vibrate(kind === 'error' ? [18, 40, 18] : kind === 'warning' ? 28 : [10, 50, 14]);
  }

  // ---- stars (the player sees paper pinwheels) ----

  get level() {
    return levels[this.levelIndex];
  }
  solved(i) {
    return this.best[i] !== UNSOLVED;
  }
  /** Three pinwheels for the fewest folds possible, two for up to two more, one for getting there at all. */
  starsFor(folds, i) {
    return folds <= levels[i].par ? 3 : folds <= levels[i].par + 2 ? 2 : 1;
  }
  stars(i) {
    return this.solved(i) ? this.starsFor(this.best[i], i) : 0;
  }
  /** all the pinwheels won on the island */
  get wheels() {
    return levels.reduce((n, _, i) => n + this.stars(i), 0);
  }
  get hasProgress() {
    return this.best.some((b) => b !== UNSOLVED);
  }

  // ---- what is open ----

  /** The binoculars at the end of the island open with enough pinwheels, and in no other way. */
  get glassOpen() {
    return this.wheels >= island.glassAt;
  }

  /** Which stops the boat may sail to. A level opens when one next to it is solved; open binoculars open every road to them. */
  get reach() {
    const open = this.glassOpen;
    return island.nodes.map((node, i) => {
      if (node.kind === 'entry') return false; // the way out to sea is not part of the demo
      if (node.kind === 'exit') return open;
      return open || node.level === 0 || this.solved(node.level) || neighbours(i).some((j) => island.nodes[j].kind === 'level' && this.solved(island.nodes[j].level));
    });
  }

  /** The levels next to a stop that are open and not solved yet. */
  fresh(node) {
    const open = this.reach;
    return neighbours(node).filter((i) => island.nodes[i].kind === 'level' && open[i] && !this.solved(island.nodes[i].level));
  }

  /** The same where the road forks, so that there is something to choose; else none. */
  get ways() {
    const stop = island.nodes[this.mapNode];
    if (this.screen !== 'map' || stop.kind !== 'level' || !this.solved(stop.level)) return [];
    const all = this.fresh(this.mapNode);
    return all.length > 1 ? all : [];
  }

  /** a new game: the boat calls to be tapped */
  get startCalls() {
    return this.screen === 'map' && this.mapNode === nodeOf(0) && !this.hasProgress;
  }

  /** The boat lies beside the open binoculars, and nobody has looked through them yet. */
  get glassCalls() {
    const stop = island.nodes[this.mapNode];
    return this.screen === 'map' && !this.mapWalk.length && this.glassOpen && !this.glassNews && !this.looked && stop.kind === 'level' && this.solved(stop.level) && neighbours(this.mapNode).includes(island.exitNode);
  }

  // ---- words on screen ----

  label(i) {
    return `${String(i + 1).padStart(2, '0')} ${levels[i].name}`;
  }
  get palette() {
    return this.screen === 'title' ? COVER : island.palette;
  }
  get headline() {
    if (this.screen === 'level') return this.label(this.levelIndex);
    if (this.screen !== 'map') return '';
    const stop = island.nodes[this.mapNode];
    return stop.kind === 'level' ? this.label(stop.level) : 'lookout';
  }
  get glassText() {
    return `binoculars: ${this.wheels} of ${island.glassAt} pinwheels.`;
  }

  get message() {
    if (this.screen === 'title') return this.titleClose != null ? '' : this.eraseAsked ? 'this folds away every pinwheel you have won.' : 'demo: the first island.';
    if (this.screen === 'map') {
      // all of these fit on one line: a second one would run into the pinwheels above
      if (this.glassNews && this.glassStart != null) return 'tap the open binoculars to look.';
      if (this.glassAsked) return this.glassText;
      if (this.ways.length) return `${this.ways.length === 2 ? 'two' : 'three'} ways on. tap one.`;
      const stop = island.nodes[this.mapNode];
      if (stop.kind === 'exit' || this.glassCalls) return 'tap the binoculars to look out.';
      if (this.solved(stop.level) && !this.glassOpen && neighbours(this.mapNode).includes(island.exitNode)) return this.glassText;
      return this.startCalls ? 'tap the boat to begin.' : '';
    }
    if (this.won) return ''; // the result card does the talking
    // what a level has to teach comes as a popup; down here only what does not go speaks, and the walkthrough while the finger drags
    return this.note || (this.drag && this.guide?.text) || '';
  }

  /** Everything the board needs to paint one frame. */
  get board() {
    const guide = this.guide;
    const side = this.drag?.dir ?? this.touched ?? guide?.side ?? this.hintSide;
    const still = !this.walk.length && !this.anim && !this.cards.length;
    return {
      screen: this.screen,
      palette: this.palette,
      now: this.now,
      view: this.view,
      titleStart: this.titleStart,
      titleClose: this.titleClose,
      titleOptions: this.titleOptions,
      titleWarn: this.eraseAsked,
      reach: this.reach,
      stars: levels.map((_, i) => this.stars(i)),
      mapTile: this.mapTile,
      mapPlayer: this.mapDraw,
      mapWalking: this.mapWalk.length > 0,
      mapOpened: this.mapOpened,
      mapWindow: this.mapWindow,
      mapTitle: this.headline,
      ways: this.ways,
      wake: this.wake,
      sailed: this.sailed,
      glassOpen: this.glassOpen && (!this.glassNews || this.glassStart != null),
      glassStart: this.glassStart,
      startCalls: this.startCalls,
      millStart: this.millStart,
      sheet: this.sheet,
      anim: this.anim,
      player: this.pdraw,
      won: this.won,
      creases: this.won || this.anim || !side ? [] : [side],
      drag: this.drag ?? this.hintLift,
      refused: this.pressRefused || this.snapping,
      guideTile: still ? (guide?.tile ?? this.hintTile) : null,
      levelOpened: this.levelOpened,
      levelClose: this.levelClose,
      landed: this.landed,
      covered: this.covered,
      gone: this.gone,
      knock: this.knock,
    };
  }

  // ---- teaching ----

  /** The first level is a walkthrough: one thing to do at a time, with a pointer. So is the second, until it is solved. */
  get guide() {
    if (this.screen !== 'level' || this.won) return null;
    if (this.levelIndex === 1 && !this.solved(1)) return this.mountainGuide;
    if (this.levelIndex !== 0) return null;
    const s = this.sheet;
    if (s.folds === 0) {
      if (this.drag) return { text: 'this side folds over you and lands on top. pull it all the way and let go.' };
      if (s.px === 1) return { text: 'you cannot sail over the hole, but the paper can move. it folds along the line beside you. drag the far side of the sheet over yourself.', side: 'right' };
      return { text: 'this is you. tap the tile at the edge of the hole to sail there.', tile: { x: 1, y: 1 } };
    }
    // after the fold: point at the goal, wherever it has landed
    const goal = this.goalTile;
    return goal ? { text: 'you did not move. the paper did. now tap the flag to sail to it.', tile: goal } : { text: 'the flag is gone. undo takes back a step.' };
  }

  get goalTile() {
    for (let y = 0; y < this.sheet.h; y++) {
      const x = this.sheet.cells[y].findIndex((c) => c.t === 'G');
      if (x >= 0) return { x, y };
    }
    return null;
  }

  /** The second level: run into a mountain, then cover it. */
  get mountainGuide() {
    const s = this.sheet;
    const goal = this.goalTile;
    if (!goal) return { text: 'the flag is gone. undo takes back a step.' };
    if (s.folds === 0) {
      if (this.cardDue) return { text: 'there are mountains between you and the flag. tap the flag and see what happens.', tile: goal };
      if (this.drag) return this.drag.dir !== 'left' || s.px !== 2 ? null : { text: 'blank paper comes down on the mountain. pull it all the way and let go.' };
      if (s.px === 2) return { text: 'you cannot sail over a mountain, so cover it. behind you lies blank paper: drag that side over yourself.', side: 'left' };
      return { text: 'go right up to the mountain. from there the paper behind you reaches it.', tile: { x: 2, y: 1 } };
    }
    if (reachable(s).some(([x, y]) => x === goal.x && y === goal.y)) return { text: 'the mountain is under the paper now, and the way is free. tap the flag.', tile: goal };
    return { text: 'the mountains are still in the way. undo takes back a step.' };
  }

  get card() {
    return this.cards[0] ?? null;
  }

  /** In a level a hint only lies there: the sheet can be played, and what the hint asks for takes one tap. */
  get noticeBlocks() {
    return !!this.notice && this.screen !== 'level';
  }
  hush() {
    if (this.screen !== 'level' || !this.notice) return;
    this.guideHushed = !!this.guide;
    this.notice = null;
  }

  /** What a level teaches pops up: its hint the first time it is opened, and each step of the walkthroughs. */
  teach() {
    if (this.screen !== 'level') return;
    if (this.knock && this.now - this.knock.at < KNOCK_TIME) return; // first it is seen what the boat ran into
    if (this.notice?.text === this.guideSaid && this.notice && !this.drag && this.guide?.text !== this.guideSaid) this.notice = null; // that step is past
    if (this.won || this.card || this.notice || this.helpOpen || this.knockDue || this.press_ || this.drag || this.anim || this.walk.length) return;
    if (this.levelClose != null || this.now - this.levelOpened <= OPEN_TIME + 0.15) return;
    if (this.gone && this.now - this.landed <= GONE_TIME) return; // a goal that is covered is first seen to go
    if (this.cardDue && this.knock) {
      const el = this.cardDue;
      this.cardDue = null;
      return this.meet(el);
    }
    const g = this.guide;
    if (g) {
      if (g.text !== this.guideSaid || (this.guideHushed && !this.note)) {
        this.guideSaid = g.text;
        this.guideHushed = false;
        this.notice = { title: 'how to play', text: g.text };
        this.note = ''; // it would peep out from under the popup
      }
    } else if (this.hintDue) {
      this.notice = { title: 'a hint', text: this.hintDue };
      this.hintDue = null;
    }
  }

  meet(el) {
    this.seen.add(el.id);
    store.set('fold.seen', [...this.seen]);
    this.cards = [el];
  }

  dismissNotice() {
    this.noticeGone = clock();
    this.notice = null;
    this.light();
  }
  dismissCard() {
    this.cards.shift();
    this.noticeGone = clock();
    this.light();
  }

  // ---- help ----

  get pointing() {
    return this.screen === 'level' && !this.won && this.pointer?.cells === this.sheet.cells ? this.pointer : null;
  }
  get onPointer() {
    return this.pointer?.x === this.sheet.px && this.pointer?.y === this.sheet.py;
  }
  get hintTile() {
    return this.onPointer ? null : this.pointing;
  }
  /** the side a hint shows, once the boat stands where it folds */
  get hintSide() {
    return (this.onPointer && !this.walk.length && this.pointing?.side) || null;
  }
  /** that side comes up a little by itself and lies down again */
  get hintLift() {
    const side = this.hintSide;
    if (!side || this.press_ || this.anim || this.knock) return null;
    const t = (this.now - this.pointer.at) % 2;
    return t > 0 && t < 1.2 ? { dir: side, turn: 1 - 0.45 * Math.sin((Math.PI * t) / 1.2) ** 2 } : null;
  }

  /** The ? button: a hint, or the tiles explained. On the two sheets that lead by the hand it says its step again. */
  openHelp() {
    if (this.screen !== 'level' || this.won || this.card || this.menuOpen || this.levelClose != null) return;
    this.notice = null;
    if (this.guide) return this.showHelp();
    this.settle();
    if (this.won) return; // the boat was on its way to the flag
    this.helpOpen = true;
    this.light();
  }
  closeHelp() {
    this.helpOpen = false;
    this.noticeGone = clock();
  }

  /** The next step from where the boat is now, and no more: first where to fold, and there, or when asked again, which side. */
  showHint() {
    this.closeHelp();
    this.settle();
    this.note = '';
    this.freshStart();
    const s = this.sheet;
    const again = !!this.pointing && !this.pointing.side;
    this.pointer = null;
    this.undoHelps = false;
    const way = wayOn(s);
    let text;
    if (way.kind === 'free') {
      this.pointer = { cells: s.cells, ...this.goalTile, side: null, at: clock() };
      text = 'the way is free. tap the flag.';
    } else if (way.kind === 'fold') {
      const here = way.x === s.px && way.y === s.py;
      this.pointer = { cells: s.cells, x: way.x, y: way.y, side: here || again ? way.dir : null, at: clock() };
      const name = { left: 'left', right: 'right', up: 'upper', down: 'lower' }[way.dir];
      text = here ? `you are in the right place. fold the ${name} side over yourself.` : again ? `sail to the tile that blinks, and there fold the ${name} side over yourself.` : 'sail to the tile that blinks. the next fold starts there.';
      // three pinwheels are out of reach on this way: whoever is after them should know
      if (s.folds > 0 && s.folds + way.left > this.level.par) text += ' there is a shorter way too, but it starts earlier.';
    } else {
      // the last step after which it could still be done
      const steps = this.history.length - this.history.findLastIndex((h) => wayOn(h).kind !== 'lost');
      this.undoHelps = true;
      text = `no way leads to the flag from here any more. tap undo ${steps === 1 ? 'once' : steps === 2 ? 'twice' : `${steps} times`} to get back to where one does.`;
    }
    this.notice = { title: 'a hint', text };
  }

  /** Whoever has been at a sheet for a while is told, once, that there is help. */
  offerHelp() {
    if (this.helpOffered || this.won || this.guide || this.pointing || this.undoHelps || this.note || this.notice || this.card || this.helpOpen || this.menuOpen) return;
    if (this.drag || this.anim || this.walk.length || this.levelClose != null || this.now - this.levelOpened <= OPEN_TIME + 0.5) return;
    if (this.now - this.cameIn <= PATIENCE.seconds && this.resets < PATIENCE.resets) return;
    this.helpOffered = true;
    this.note = 'stuck? tap the question mark for a hint.';
  }

  /** Every element on this sheet, explained again, and what the level itself has to say. */
  showHelp() {
    this.closeHelp();
    this.settle();
    if (this.won) return; // the boat was on its way to the flag
    this.cards = ELEMENTS.filter((e) => appears(e, this.level.rows));
    this.guideSaid = '';
    if (this.level.hint) this.hintDue = this.level.hint;
  }

  // ---- screens ----

  show(next) {
    this.screen = next;
    this.zoom = 1;
    this.glassAsked = false;
    if (next !== 'map') {
      this.sailOn = null;
      if (this.glassStart != null) this.glassNews = false; // it has been seen
      this.glassStart = null;
    }
    this.millStart = null; // a start that was not seen to its end is shown again
    if (next === 'map') {
      this.mapOpened = clock();
      this.mapLook = null;
      this.camFresh = true;
      this.wake = [];
      this.wakeAt = { ...this.mapDraw };
      // every sheet on the island has its three pinwheels: its windmill is seen starting up, once
      if (!this.millShown && levels.every((_, i) => this.stars(i) === 3)) {
        this.millStart = this.mapOpened + 0.9;
        this.millRang = false;
      }
    }
    if (next !== 'level') {
      // the result card belongs to the level it was won on
      this.result = null;
      this.resultUp = false;
      this.starsShown = 0;
    }
    this.music.setTrack('music-grass');
  }

  get titleOptions() {
    return this.hasProgress ? ['continue', this.eraseAsked ? 'start over?' : 'new game'] : ['start'];
  }

  /** The title's "new game". With progress saved it asks once more before wiping it. */
  newGame() {
    if (this.screen !== 'title' || this.titleClose != null) return;
    if (this.hasProgress && !this.eraseAsked) {
      this.eraseAsked = true;
      this.light();
      return;
    }
    for (const key of ['scores', 'level', 'seen', 'hinted', 'mills', 'looked']) store.remove(`fold.${key}`);
    this.best = levels.map(() => UNSOLVED);
    this.seen = new Set();
    this.hinted = new Set();
    this.millShown = false;
    this.looked = false;
    this.glassNews = false;
    this.endDue = false;
    this.sailed = 0;
    this.load(0);
    this.place(nodeOf(0));
    this.leaveTitle();
  }
  continueGame() {
    if (this.screen === 'title') this.leaveTitle();
  }
  /** The cover closes; the map comes when it is gone. */
  leaveTitle() {
    if (this.titleClose != null) return;
    this.eraseAsked = false;
    this.titleClose = clock();
    this.music.play('sfx-fold', 0.3);
    this.light();
  }
  toTitle() {
    if (this.screen !== 'map') return;
    this.place(this.mapNode);
    this.titleStart = clock();
    this.titleClose = null;
    this.show('title');
    this.light();
  }

  // ---- map ----

  place(node) {
    this.mapNode = node;
    const { x, y } = island.nodes[node];
    this.mapTile = { x, y };
    this.mapDraw = { x, y };
    this.mapWalk = [];
  }

  /** Sail along the roads to another stop, passing only through open ones. */
  walkToNode(target) {
    const open = this.reach;
    if (!open[target] || target === this.mapNode || this.mapWalk.length) return;
    const from = new Map([[this.mapNode, this.mapNode]]);
    const queue = [this.mapNode];
    for (let i = 0; i < queue.length && !from.has(target); i++) {
      for (const next of neighbours(queue[i])) {
        if (!open[next] || from.has(next)) continue;
        from.set(next, queue[i]);
        queue.push(next);
      }
    }
    if (!from.has(target)) return;
    const hops = [target];
    while (hops[0] !== this.mapNode) hops.unshift(from.get(hops[0]));
    for (let k = 0; k + 1 < hops.length; k++) this.mapWalk.push(...roadBetween(hops[k], hops[k + 1]).slice(1));
    this.mapNode = target;
    this.mapLook = null;
    this.glassAsked = false;
    this.light();
  }

  /** A swipe, or an arrow key, takes the road that leaves that way, if there is one. */
  mapSwipe(dir) {
    if (this.mapWalk.length) return;
    const open = this.reach;
    const [dx, dy] = DIRS[dir];
    for (const next of neighbours(this.mapNode)) {
      if (!open[next]) continue;
      const pts = roadBetween(this.mapNode, next);
      if (pts[1].x - pts[0].x === dx && pts[1].y - pts[0].y === dy) return this.walkToNode(next);
    }
  }

  /** The boat has reached the stop it was sailing to. The binoculars show that there is more. */
  arrive() {
    if (island.nodes[this.mapNode].kind !== 'exit') return;
    if (this.glassStart != null) this.glassNews = false;
    this.looked = true;
    store.set('fold.looked', true);
    this.notice = { title: 'what is out there?', text: 'the next island, and more behind it. they are in the app, which is coming to iphone and android.' };
    this.light();
  }

  enterLevel() {
    if (this.mapWalk.length) return;
    const stop = island.nodes[this.mapNode];
    if (stop.kind !== 'level') return this.arrive();
    this.load(stop.level);
    this.show('level');
    this.tap();
    // a new element is explained the first time its level is opened
    const el = elementById(this.level.intro);
    const wall = ELEMENTS[0];
    if (el && !this.seen.has(el.id)) {
      // mountains are met first and explained then
      if (this.levelIndex === 1 && !this.solved(1)) this.cardDue = el;
      else this.meet(el);
    } else if (this.levelIndex > 1 && !this.seen.has(wall.id) && appears(wall, this.level.rows)) {
      this.meet(wall); // whoever got past level 2 without running into one
    }
    // its hint pops up the first time the level is opened
    if (this.level.hint && !this.hinted.has(this.level.name)) {
      this.hinted.add(this.level.name);
      store.set('fold.hinted', [...this.hinted]);
      this.hintDue = this.level.hint;
    }
  }

  /** The level that follows this one, if it is open. Not where the road forks: which way to go is for the player to say, on the map. */
  get nextLevel() {
    const n = this.levelIndex + 1;
    if (n > LAST || !this.reach[nodeOf(n)]) return null;
    const fresh = this.fresh(nodeOf(this.levelIndex));
    if (fresh.length > 1) return null;
    // come by another way and that one is solved already: then on to a neighbour that is not
    return this.solved(n) && fresh.length ? island.nodes[fresh[0]].level : n;
  }
  /** Straight on: this sheet folds away, the boat sails on, the next one unfolds. */
  toNext() {
    const n = this.nextLevel;
    if (n == null || this.screen !== 'level' || this.levelClose != null) return;
    this.goingOn = n;
    this.toMap();
  }
  /** Leave the level: its sheet folds itself away first, then the map comes. */
  toMap() {
    if (this.screen !== 'level' || this.levelClose != null) return;
    this.settle();
    this.notice = null;
    this.result = null;
    this.resultUp = false;
    this.levelClose = clock();
    this.music.play('sfx-fold', 0.2);
  }
  leaveLevel() {
    this.levelClose = null;
    this.place(nodeOf(this.levelIndex));
    this.show('map');
    // a windmill starting up or news of the binoculars is worth staying for: then the boat waits
    if (this.goingOn != null && this.millStart == null && !this.glassNews && !this.endDue) {
      this.sailOn = this.goingOn;
      this.sailStarted = false;
      this.sailLanded = null;
    }
    this.goingOn = null;
  }

  // ---- level flow ----

  load(i) {
    this.levelIndex = i;
    store.set('fold.level', i);
    this.freshStart();
    this.notice = null; // it spoke of the sheet as it was
    this.sheet = parseLevel(this.level.rows);
    this.levelOpened = clock(); // the sheet unfolds
    this.levelClose = null;
    this.goingOn = null; // started again while it was folding away: nobody is on the way to the next one
    this.pointer = null; // what a hint points at: { cells, x, y, side, at }
    this.undoHelps = false; // a hint has sent the player back: undo leads to where the flag can still be reached
    this.helpOpen = false;
    this.hintDue = null;
    this.guideSaid = ''; // the walkthrough step that has already been said
    this.guideHushed = false; // the player set to work while it was up: it comes back if that leads nowhere
    this.cardDue = null;
    this.knock = null; // what the boat ran into: { x, y, dx, dy, at }
    this.knockDue = null;
    this.bounced = null;
    this.snapping = false;
    this.pressRefused = false;
    this.clearFold();
    this.history = [];
    this.walk = [];
    this.lastStep = 0;
    this.won = false;
    this.anim = null;
    this.note = '';
    this.drag = null; // the side of the sheet being dragged over the boat: { dir, turn }
    this.touched = null; // the side under a finger that has not started dragging yet: its crease shows
    this.press_ = null;
    this.result = null; // { folds, stars, at }
    this.resultUp = false;
    this.starsShown = 0;
    this.cards = []; // explanation cards waiting to be read; the first one is on screen
    this.zoom = 1;
    this.cam = this.centre(this.sheet);
    this.pdraw = { x: this.sheet.px, y: this.sheet.py };
  }

  /** what the last fold covered, and when it landed */
  clearFold() {
    this.covered = [];
    this.gone = null;
    this.landed = 0;
  }
  /** Patience starts over, and nothing is pointed at. */
  freshStart() {
    this.resets = 0;
    this.helpOffered = false;
    this.cameIn = clock();
  }

  undo() {
    this.settle();
    const last = this.history.pop();
    if (!last) return;
    this.sheet = last;
    if (this.undoHelps) this.undoHelps = wayOn(last).kind === 'lost'; // the button keeps its colour until it has done its work
    if (!this.undoHelps) this.notice = null; // and so does the hint that asked for it
    this.clearFold();
    this.won = false;
    this.result = null;
    this.resultUp = false;
    this.starsShown = 0;
    this.note = '';
  }

  reset() {
    const kept = this.won ? null : { resets: this.resets + (this.sheet.folds > 0 ? 1 : 0), cameIn: this.cameIn, helpOffered: this.helpOffered };
    this.load(this.levelIndex);
    if (kept) Object.assign(this, kept); // played again it starts anew; stuck, it does not
  }

  /** Fold the side of the sheet lying in `dir` over the boat. `turn` is how far round the finger has already brought it. */
  fold(dir, turn = 1) {
    if (this.won) return;
    this.settle();
    this.note = '';
    const s = this.sheet;
    const r = fold(s, dir);
    if (r.error) return r.error === 'crushed' ? this.bounce(dir, turn) : this.refuse(r.error);
    this.history.push(s);
    this.undoHelps = false;
    // the rest of the swing takes its share of the full time
    const duration = Math.max(0.12, FOLD_TIME * ((Math.PI - Math.acos(turn)) / Math.PI));
    this.anim = { from: s, dir, start: clock(), from0: turn, to: -1, duration };
    this.clearFold();
    this.landed = clock() + duration;
    const { vertical, line } = creaseFor(s, dir);
    for (let y = 0; y < s.h; y++) {
      for (let x = 0; x < s.w; x++) {
        const v = vertical ? x : y;
        const lifted = dir === 'left' || dir === 'up' ? v < line : v >= line;
        if (!lifted || s.cells[y][x].t === ' ') continue;
        const lx = vertical ? 2 * line - 1 - x : x;
        const ly = vertical ? y : 2 * line - 1 - y;
        const under = at(s, lx, ly);
        if (!under) continue;
        const spot = { x: s.ox + lx, y: s.oy + ly };
        if (under.t === 'G') this.gone = spot;
        else if ((under.t === '#' || under.t === ' ') && at(r, spot.x - r.ox, spot.y - r.oy)?.t !== under.t) this.covered.push({ ...spot, t: under.t });
      }
    }
    this.sheet = r;
    this.tap();
    this.music.play('sfx-fold', 0.3);
    this.checkWin();
  }

  /** The side comes over, touches the boat with the mountain that may not land there, and springs back. */
  bounce(dir, turn) {
    this.settle();
    this.note = '';
    this.snapping = true;
    this.bounced = dir;
    this.anim = { from: this.sheet, dir, start: clock(), from0: turn, to: TOUCH_TURN, duration: Math.max(0.05, (0.3 * (turn - TOUCH_TURN)) / 1.55) };
    this.tap();
  }

  /** A fold that cannot be made: say why, and let the sheet shudder. */
  refuse(error) {
    this.note = { edge: 'nothing on that side to fold', pinned: 'that side is pinned down', crushed: 'a mountain would land on you' }[error];
    this.shake = 8;
    this.buzz('error');
  }

  /** A step with the keyboard. */
  move(dir) {
    if (this.won) return;
    this.hush();
    this.settle();
    this.note = '';
    const r = move(this.sheet, dir);
    if (!r) return this.sailUpTo(this.sheet.px + DIRS[dir][0], this.sheet.py + DIRS[dir][1]);
    this.history.push(this.sheet);
    this.sheet = r;
    this.checkWin();
  }

  /** Tap to sail: the shortest way over open tiles, played back step by step. False if there is none. */
  walkTo(tx, ty) {
    if (this.won) return false;
    this.settle();
    const s = this.sheet;
    if (!canWalk(s, tx, ty)) return false;
    const key = (x, y) => y * s.w + x;
    const from = new Map([[key(s.px, s.py), null]]);
    const queue = [[s.px, s.py]];
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      for (const dir of DIR_NAMES) {
        const nx = x + DIRS[dir][0];
        const ny = y + DIRS[dir][1];
        if (!canWalk(s, nx, ny) || from.has(key(nx, ny))) continue;
        from.set(key(nx, ny), { at: key(x, y), dir });
        queue.push([nx, ny]);
      }
    }
    const path = [];
    for (let hop = from.get(key(tx, ty)); hop; hop = from.get(hop.at)) path.unshift(hop.dir);
    if (!path.length) return false;
    this.history.push(s);
    this.note = '';
    this.walk = path;
    this.lastStep = 0;
    return true;
  }

  /**
   * A tap where no way leads: the boat sails as near as it can and knocks against what stops it. That is the first
   * thing in the way on the road with the fewest things in the way.
   */
  sailUpTo(tx, ty) {
    const s = this.sheet;
    if (this.won || !at(s, tx, ty) || (tx === s.px && ty === s.py)) return;
    const key = (x, y) => y * s.w + x;
    const cost = new Map([[key(s.px, s.py), 0]]);
    const from = new Map();
    const open = [[s.px, s.py]];
    while (open.length) {
      let best = 0;
      open.forEach((o, i) => {
        if (cost.get(key(...o)) < cost.get(key(...open[best]))) best = i;
      });
      const [x, y] = open.splice(best, 1)[0];
      for (const [dx, dy] of Object.values(DIRS)) {
        if (!at(s, x + dx, y + dy)) continue;
        const c = cost.get(key(x, y)) + (canWalk(s, x + dx, y + dy) ? 0 : 1);
        if (c >= (cost.get(key(x + dx, y + dy)) ?? Infinity)) continue;
        cost.set(key(x + dx, y + dy), c);
        from.set(key(x + dx, y + dy), [x, y]);
        open.push([x + dx, y + dy]);
      }
    }
    const road = [[tx, ty]];
    while (from.has(key(...road[0]))) road.unshift(from.get(key(...road[0])));
    const n = road.findIndex(([x, y]) => !canWalk(s, x, y));
    if (n < 1) return;
    this.walkTo(...road[n - 1]);
    this.knockDue = { x: road[n][0], y: road[n][1] };
  }

  /** The boat has got there: it knocks, and the game says what is in the way. */
  knockNow() {
    const { x, y } = this.knockDue;
    this.knockDue = null;
    const s = this.sheet;
    const dx = x - s.px;
    const dy = y - s.py;
    const near = Math.abs(dx) + Math.abs(dy) === 1;
    this.knock = { x: s.ox + x, y: s.oy + y, dx: near ? dx : 0, dy: near ? dy : 0, at: clock() };
    this.note = at(s, x, y).t === '#' ? 'the mountain stops the boat. fold blank paper over it.' : 'the hole stops the boat. fold paper over it.';
    this.buzz('warning');
  }

  checkWin() {
    if (this.won || !isWon(this.sheet)) return;
    this.won = true;
    this.walk = [];
    const i = this.levelIndex;
    const { folds } = this.sheet;
    const wasOpen = this.glassOpen;
    if (!this.solved(i) || folds < this.best[i]) {
      this.best[i] = folds;
      store.set('fold.scores', Object.fromEntries(levels.flatMap((l, n) => (this.solved(n) ? [[l.name, this.best[n]]] : []))));
    }
    if (!wasOpen && this.glassOpen) this.glassNews = true;
    // the level beside the binoculars is the end of the island
    this.endDue = neighbours(nodeOf(i)).includes(island.exitNode) && !this.glassOpen;
    this.buzz('success');
    this.music.play('sfx-win');
    this.result = { folds, stars: this.starsFor(folds, i), at: clock() + 0.55 };
    this.resultUp = false;
    this.starsShown = 0;
  }

  // ---- options ----

  openMenu() {
    if (this.noticeBlocks || this.card || this.resultUp || this.helpOpen) return;
    this.settle();
    this.menuOpen = true;
    this.light();
  }
  closeMenu() {
    this.menuOpen = false;
    this.noticeGone = clock(); // the tap that closed it is not a tap on the board
  }
  toggleMusic() {
    this.musicOn = !this.musicOn;
    store.set('fold.music', this.musicOn);
    this.syncSound();
  }
  toggleSound() {
    this.soundOn = !this.soundOn;
    store.set('fold.sound', this.soundOn);
    this.syncSound();
    this.music.play('sfx-star2', 0.5); // so the switch can be heard
  }
  toggleHaptics() {
    this.hapticsOn = !this.hapticsOn;
    store.set('fold.haptics', this.hapticsOn);
    this.tap();
  }
  syncSound() {
    this.music.set(this.appActive, this.musicOn, this.soundOn);
  }
  /** Called as the page comes to the front or leaves it. */
  setActive(active) {
    this.appActive = active;
    this.syncSound();
  }

  // ---- the view ----

  /** Points per art pixel with everything at rest: whole device pixels, so the pixel art stays crisp. */
  get restUnit() {
    const { column: w, h, scale, u } = this.desk;
    let tw = 10.5; // the cover
    let th = 17;
    if (this.screen === 'map') [tw, th] = [island.w + 1, 14.5]; // a longer map scrolls
    else if (this.screen === 'level') [tw, th] = [Math.max(...this.level.rows.map((r) => r.length)) + 1.5, this.level.rows.length + 1.5];
    const high = this.screen === 'level' ? h - 200 * u : h; // clear of the name and the buttons
    const fit = Math.min((w * scale) / (tw * T), (high * scale) / (th * T));
    return clamp(Math.floor(fit), 1, Math.floor(8 * scale)) / scale;
  }

  /** what the words above and below the map take of the screen, in points */
  get mapTop() {
    return 125 * this.desk.u;
  }
  get mapBottom() {
    return 182 * this.desk.u;
  }

  /** What is in sight of the desk, in art pixels. */
  get view() {
    const unit = this.restUnit;
    const w = this.desk.w / unit;
    const h = this.desk.h / unit;
    return { x: this.cam.x * T - w / 2, y: this.cam.y * T - h / 2, w, h };
  }
  get mapWindow() {
    const { x, y, w, h } = this.view;
    const unit = this.restUnit;
    return { x, y: y + this.mapTop / unit, w, h: h - (this.mapTop + this.mapBottom) / unit };
  }

  /** The nearest to a place the middle of the view may be, so that the map does not leave the screen. */
  mapClamp(p) {
    const tile = this.restUnit * T;
    const half = this.desk.h / 2;
    const low = (half - this.mapTop) / tile - 0.6;
    const high = island.h + 0.6 - (half - this.mapBottom) / tile;
    return { x: island.w / 2, y: low > high ? (low + high) / 2 : clamp(p.y, low, high) };
  }

  /** Where the view of the map wants to be: with the boat, unless something is happening elsewhere. */
  get mapCam() {
    if (this.mapLook) return this.mapClamp(this.mapLook);
    let spot = this.mapDraw;
    if (!this.mapWalk.length) {
      const exit = island.nodes[island.exitNode];
      if (this.millStart != null) spot = { x: island.mill[0], y: island.mill[1] };
      else if (this.glassStart != null && this.now < this.glassStart + 1.4) spot = exit;
      else if (this.glassCalls && this.now > this.mapOpened + 1.8) spot = exit;
    }
    // the boat stands in the middle of what is in sight, not of the screen
    return this.mapClamp({ x: spot.x + 0.5, y: spot.y + 0.5 + (this.mapBottom - this.mapTop) / 2 / (this.restUnit * T) });
  }

  centre(s) {
    return { x: s.ox + s.w / 2, y: s.oy + s.h / 2 };
  }

  /**
   * The view that shows the sheet and the place where its `dir` side lands, clear of the buttons: as near as it can be
   * to the view at rest, and that very view if it is all in sight already.
   */
  viewOf(s, dir) {
    const { column: w, h, scale, u } = this.desk;
    const c = this.centre(s);
    const { vertical, line } = creaseFor(s, dir);
    const len = vertical ? s.w : s.h;
    const low = Math.min(0, dir === 'right' || dir === 'down' ? 2 * line - len : 0) - 0.3;
    const high = Math.max(len, dir === 'left' || dir === 'up' ? 2 * line : 0) + 0.3;
    const x0 = s.ox + (vertical ? low : -0.3);
    const x1 = s.ox + (vertical ? high : s.w + 0.3);
    const y0 = s.oy + (vertical ? -0.3 : low);
    const y1 = s.oy + (vertical ? s.h + 0.3 : high);
    // the room between the name at the top and the buttons at the bottom
    const top = h / 2 - 120 * u;
    const bottom = h / 2 - 80 * u;
    const rest = this.restUnit;
    const fit = Math.min(w / ((x1 - x0) * T), (top + bottom) / ((y1 - y0) * T));
    const unit = Math.min(rest, Math.max(1, Math.floor(fit * scale)) / scale);
    const tile = unit * T;
    const half = w / 2 / tile;
    return { x: Math.max(x1 - half, Math.min(x0 + half, c.x)), y: Math.max(y1 - bottom / tile, Math.min(y0 + top / tile, c.y)), zoom: unit / rest };
  }

  /**
   * The view follows a side as it comes up and swings over, and once the paper lies still it drifts to the sheet's new
   * centre, so the paper is seen to move and the boat to stay put.
   */
  moveView(frames) {
    let goal = { ...this.centre(this.sheet), zoom: 1 };
    let keep = 0.93;
    const a = this.anim;
    const lifted = a ? [a.from, a.dir, animTurn(a, this.now)] : this.drag ? [this.sheet, this.drag.dir, this.drag.turn] : null;
    if (lifted) {
      // all the way out when the side is well up, hardly at all for a tap that slid; one that is held down stays near
      const [s, dir, turn] = lifted;
      const part = this.pressRefused || this.snapping ? 0 : clamp((0.9 - turn) / 0.4, 0, 1);
      const rest = this.centre(s);
      const wide = this.viewOf(s, dir);
      goal = { x: rest.x + (wide.x - rest.x) * part, y: rest.y + (wide.y - rest.y) * part, zoom: 1 + (wide.zoom - 1) * part };
      keep = 0.8;
    } else if (this.press_) return; // a finger holds the paper
    const k = 1 - keep ** frames;
    this.cam = { x: this.cam.x + (goal.x - this.cam.x) * k, y: this.cam.y + (goal.y - this.cam.y) * k };
    this.zoom += (goal.zoom - this.zoom) * k;
    if (Math.abs(goal.zoom - this.zoom) < 0.004) this.zoom = goal.zoom;
  }

  /** How the desk maps onto the screen: points per art pixel, and where desk (0, 0) lies. */
  layout(desk) {
    this.desk = desk;
    const unit = this.restUnit * (this.screen === 'level' ? this.zoom : 1);
    const snap = (v) => Math.round(v * desk.scale) / desk.scale;
    return { unit, x: snap(desk.w / 2 - this.cam.x * T * unit), y: snap(desk.h / 2 - this.cam.y * T * unit) };
  }

  // ---- touch ----

  /** A point on screen, in tiles on the sheet, measured from the middle of the boat's tile. */
  offset(p, layout) {
    const s = this.sheet;
    return { x: (p.x - layout.x) / (T * layout.unit) - s.ox - (s.px + 0.5), y: (p.y - layout.y) / (T * layout.unit) - s.oy - (s.py + 0.5) };
  }
  /** Which side of the sheet a point lies on, seen from the boat; null on the boat's own tile. */
  side(p, layout) {
    const o = this.offset(p, layout);
    if (Math.max(Math.abs(o.x), Math.abs(o.y)) <= 0.5) return null;
    return Math.abs(o.x) > Math.abs(o.y) ? (o.x > 0 ? 'right' : 'left') : o.y > 0 ? 'down' : 'up';
  }
  /** How far a point is from the crease of a side, in tiles; negative once it has crossed over. */
  distance(p, dir, layout) {
    const o = this.offset(p, layout);
    const [dx, dy] = DIRS[dir];
    return (dx !== 0 ? o.x * dx : o.y * dy) - 0.5;
  }

  /**
   * The side a drag turns over: the paper goes the way the finger goes, so pulling down brings the upper side down,
   * wherever on the sheet the finger is. Null until it has really moved. A drag too slanted to tell turns the side the
   * finger came down on, if that is one of the two.
   */
  pulled(press, p, grabbed) {
    const dx = p.x - press.start.x;
    const dy = p.y - press.start.y;
    if (Math.hypot(dx, dy) < 8) return null;
    const across = dx > 0 ? 'left' : 'right';
    const along = dy > 0 ? 'up' : 'down';
    const [ax, ay] = [Math.abs(dx), Math.abs(dy)];
    if (Math.max(ax, ay) < 1.4 * Math.min(ax, ay) && (grabbed === across || grabbed === along)) return grabbed;
    return ax > ay ? across : along;
  }

  /**
   * How far round a dragged side is. It follows the finger as if held at the point it was picked up; a point far from
   * the crease counts as nearer, so no drag has to cross the whole sheet. A finger that came down elsewhere on the
   * paper turns the side by how far it has moved.
   */
  turnAt(p, press) {
    const grip = press.reach > 0 ? clamp(press.reach, 0.6, 1.6) : 1.3;
    return clamp((grip - (press.reach - this.distance(p, press.dir, press.layout))) / grip, -1, 1);
  }

  /** The map moves up and down under the finger. */
  pressMap(p, layout) {
    if (this.mapWalk.length || this.sailOn != null || this.notice || this.menuOpen) return;
    if (!this.press_) {
      this.press_ = { layout, start: p, began: clock(), far: 0 };
      this.mapHeld = { ...this.cam };
      this.mapScrolls = false;
    }
    const press = this.press_;
    const dx = p.x - press.start.x;
    const dy = p.y - press.start.y;
    press.far = Math.max(press.far, Math.hypot(dx, dy));
    if (!this.mapScrolls && Math.abs(dy) >= 8 && Math.abs(dy) > Math.abs(dx)) this.mapScrolls = true;
    if (this.mapScrolls) this.mapLook = this.mapClamp({ x: 0, y: this.mapHeld.y - dy / (T * layout.unit) });
  }

  /** The wheel, or two fingers on a trackpad, move the map as well. False if there was nothing to move. */
  scroll(dy) {
    if (this.screen !== 'map' || this.mapWalk.length || this.sailOn != null || this.notice || this.menuOpen || this.press_) return false;
    const from = this.mapClamp(this.mapLook ?? this.cam);
    const to = this.mapClamp({ x: 0, y: from.y + dy / (T * this.restUnit) });
    if (Math.abs(to.y - from.y) < 0.001) return false;
    this.mapLook = to;
    return true;
  }

  /** A finger is down, or moving, on the board. Dragging a side of the sheet turns it over with the finger. */
  press(p, layout) {
    if (this.screen === 'map') return this.pressMap(p, layout);
    if (this.screen !== 'level' || this.won || this.card || this.menuOpen || this.helpOpen || this.levelClose != null || this.now - this.levelOpened < OPEN_TIME) return;
    if (!this.press_) {
      this.settle();
      // the view is remembered as it was at touch-down, so the paper stays under the finger
      this.press_ = { layout, start: p, began: clock(), far: 0, dir: null, reach: 0 };
      this.pressRefused = false;
      const dir = this.side(p, layout); // the crease of the side under the finger shows, if it would fold
      if (dir && !fold(this.sheet, dir).error) this.touched = dir;
    }
    const press = this.press_;
    press.far = Math.max(press.far, Math.hypot(p.x - press.start.x, p.y - press.start.y));
    if (!press.dir) {
      const dir = this.pulled(press, p, this.side(press.start, press.layout));
      if (!dir) return;
      const { error } = fold(this.sheet, dir);
      this.touched = error ? null : dir;
      // A side that will not fold still lifts a little under the finger, so that it is seen to resist; only one with
      // nothing on it gives the finger nothing to hold, and then the finger may yet go another way.
      if (error === 'edge') return;
      this.pressRefused = !!error;
      this.hush();
      press.dir = dir;
      press.reach = this.distance(press.start, dir, press.layout);
    }
    let turn = this.turnAt(p, press);
    if (this.pressRefused) {
      // with a mountain that would land on the boat it comes over until it touches it; held by a pin it only comes up a little way
      turn = fold(this.sheet, press.dir).error === 'crushed' ? Math.max(turn < 0 ? turn * 0.7 : turn, TOUCH_TURN) : 1 - (0.3 * (1 - turn)) / 2;
    }
    if (!this.drag && turn >= 0.94) return;
    if (!this.drag) this.light(); // the finger has started pulling
    this.drag = { dir: press.dir, turn };
  }

  /** The finger has lifted: a tap sails, a drag folds. `flick` is where the finger was heading. */
  touch(start, end, flick, layout) {
    if (this.press_) this.press(end, this.press_.layout); // a quick flick may have sent nothing in between
    const held = this.press_;
    const dragged = this.drag;
    this.press_ = null;
    this.drag = null;
    this.touched = null;
    if (this.card) return this.dismissCard();
    // a popup is up, or the tap that put it away is only now arriving here
    if (this.noticeBlocks || this.menuOpen || this.helpOpen || clock() - this.noticeGone < 0.2) return;
    this.hush();
    const { unit, x: ox, y: oy } = held?.layout ?? layout; // the view may have moved since the finger came down
    // where the finger went down, in tiles on the desk
    const tx = (start.x - ox) / (T * unit);
    const ty = (start.y - oy) / (T * unit);
    const swiped = Math.hypot(end.x - start.x, end.y - start.y) >= SWIPE;
    if (this.screen === 'title') return this.touchTitle(ty * T - this.view.y - Math.round(this.view.h * 0.5));
    if (this.screen === 'map') return this.touchMap(tx, ty, start, flick, unit, held);
    // a touch that did not begin on this sheet (it came down on a card, or before the sheet had unfolded) is not a tap on it
    if (this.won || !held || this.now - this.levelOpened < OPEN_TIME) return;
    const x = Math.floor(tx - this.sheet.ox);
    const y = Math.floor(ty - this.sheet.oy);
    const refused = this.pressRefused;
    this.pressRefused = false;
    if (!dragged) {
      if (swiped) {
        // a drag that turned nothing: there is no paper on that side, and the game says so
        const dir = this.pulled(held, end, this.side(held.start, held.layout));
        if (dir && fold(this.sheet, dir).error) this.fold(dir);
      } else if (!this.walkTo(x, y)) this.sailUpTo(x, y);
      return;
    }
    // let go with the side past upright, or flicked that way
    const { dir, turn } = dragged;
    const over = turn < 0.15 || this.turnAt(flick, held) < -0.3;
    const drop = (duration) => {
      this.anim = { from: this.sheet, dir, start: clock(), from0: turn, to: 1, duration };
    };
    // a quick touch that only slid a little was meant as a tap: the paper drops back, and then the boat goes
    const slipped = held.far < SWIPE && clock() - held.began < 0.4;
    if (slipped && (refused || turn >= 0.15) && this.turnAt(flick, held) >= -0.3 && this.walkTo(x, y)) {
      this.snapping = refused;
      return drop(0.1);
    }
    if (refused) {
      const { error } = fold(this.sheet, dir);
      if (error === 'crushed' && over) return this.bounce(dir, turn);
      this.snapping = true; // it was held down all along: it snaps back, and the game says why
      drop(0.18);
      return this.refuse(error);
    }
    if (over) this.fold(dir, turn);
    else drop(0.16);
  }

  /** `y` is measured in art pixels from the horizon, as the choices are */
  touchTitle(y) {
    if (this.titleClose != null || this.now - this.titleStart <= 0.7) return;
    const on = (n) => y >= titleStrip(n) - 2 && y < titleStrip(n) + STRIP_H + 2;
    if (!this.hasProgress) this.newGame(); // nothing saved yet: a tap anywhere begins
    else if (on(0)) this.continueGame();
    else if (on(1)) this.newGame();
    else this.eraseAsked = false; // a tap beside them takes "start over?" back
  }

  touchMap(tx, ty, start, flick, unit, held) {
    if (this.mapScrolls) {
      // let go: it glides on a little, the way it was going
      this.mapScrolls = false;
      if ((held?.far ?? 0) >= SWIPE) {
        this.mapLook = this.mapClamp({ x: 0, y: this.mapHeld.y - (flick.y - start.y) / (T * unit) });
        return;
      }
      this.mapLook = null;
    }
    if (this.sailOn != null || this.mapWalk.length || !held || held.far >= SWIPE) return;
    // the map goes on under the words above and below it: a tap there means nothing on it
    if (start.y < this.mapTop || start.y > this.desk.h - this.mapBottom) return;
    // the nearest stop, if the tap landed on or right next to it
    const far = (n) => Math.hypot(tx - n.x - 0.5, ty - n.y - 0.5);
    const { nodes } = island;
    const hit = nodes.reduce((best, n, i) => (n.kind !== 'entry' && far(n) < far(nodes[best]) ? i : best), 1);
    if (far(nodes[hit]) >= 0.9) return;
    if (hit === this.mapNode) this.enterLevel();
    else if (this.reach[hit]) this.walkToNode(hit);
    else {
      this.glassAsked = hit === island.exitNode;
      this.buzz('error');
    }
  }

  /** A touch that the browser took away (a call, a gesture of its own): nothing happens, the paper drops back. */
  cancelTouch() {
    if (this.drag && this.screen === 'level') this.anim = { from: this.sheet, dir: this.drag.dir, start: clock(), from0: this.drag.turn, to: 1, duration: 0.16 };
    this.press_ = null;
    this.drag = null;
    this.touched = null;
    this.pressRefused = false;
    this.mapScrolls = false;
  }

  // ---- time ----

  /** Finish anything still in motion so the next input acts on the real state. */
  settle() {
    while (this.walk.length) this.step();
    this.knock = null;
    this.knockDue = null;
    this.bounced = null;
    this.anim = null;
    this.snapping = false;
  }

  step() {
    this.sheet = move(this.sheet, this.walk.shift()) ?? this.sheet;
    this.checkWin();
  }

  tick() {
    const t = clock();
    const frames = this.lastTick === 0 ? 1 : Math.min(4, (t - this.lastTick) * 60);
    this.lastTick = t;
    this.now = t;
    if (this.screen === 'title') {
      if (this.titleClose != null && t - this.titleClose >= 0.75) {
        this.titleClose = null;
        this.show('map');
      }
    } else if (this.screen === 'map') this.tickMap(t, frames);
    else this.tickLevel(t, frames);
  }

  tickMap(t, frames) {
    // the boat on the line sails on by the pinwheels just won, and the binoculars colour up as it gets there
    const won = this.wheels;
    if (t - this.mapOpened > 0.5 && this.sailed !== won) this.sailed = Math.min(won, this.sailed + (5 * frames) / 60);
    if (this.glassNews && this.glassStart == null && this.sailed >= island.glassAt) {
      this.glassStart = t;
      this.buzz('success');
      this.music.play('sfx-unlock', 0.7);
    }
    // the end of the island with the binoculars still shut: that there is more, and what is still missing here
    if (this.glassOpen) this.endDue = false; // opened since, on another level
    if (this.endDue && t - this.mapOpened > 0.9 && this.sailed === won && !this.mapWalk.length && !this.notice && !this.menuOpen) {
      this.endDue = false;
      const missing = island.glassAt - won;
      this.notice = {
        title: 'the end of leaf island',
        text: `there are more islands in the app, which is coming to iphone and android. here ${missing} more pinwheel${missing === 1 ? ' opens' : 's open'} the binoculars: play a sheet again and use fewer folds.`,
      };
      this.light();
    }
    if (this.millStart != null) {
      if (!this.millRang && t >= this.millStart) {
        this.millRang = true;
        this.buzz('success');
        this.music.play('sfx-star3', 0.5);
      }
      if (t - this.millStart >= 1.6) {
        this.millStart = null;
        this.millShown = true;
        store.set('fold.mills', [0]);
      }
    }
    // a tile every ninth of a second, slow enough to follow; faster on a long way
    if (this.mapWalk.length && t - this.lastStep > (this.mapWalk.length > 14 ? 0.05 : 0.11)) {
      this.lastStep = t;
      this.mapTile = this.mapWalk.shift();
      if (!this.mapWalk.length) this.arrive();
    }
    // "next": a moment to see the map, the sail to the next sheet, a breath there, then in
    if (this.sailOn != null && !this.menuOpen) {
      if (!this.sailStarted) {
        if (t - this.mapOpened > 0.8) {
          this.sailStarted = true;
          this.walkToNode(nodeOf(this.sailOn));
          if (!this.mapWalk.length) this.sailOn = null; // no way there after all: the map is the player's
        }
      } else if (!this.mapWalk.length) {
        this.sailLanded ??= t;
        if (t - this.sailLanded > 0.6) return this.enterLevel();
      }
    }
    const k = 1 - 0.5 ** frames;
    this.mapDraw = { x: this.mapDraw.x + (this.mapTile.x - this.mapDraw.x) * k, y: this.mapDraw.y + (this.mapTile.y - this.mapDraw.y) * k };
    // the water it leaves behind, close enough together to make a line however fast it sails
    const dx = this.mapDraw.x - this.wakeAt.x;
    const dy = this.mapDraw.y - this.wakeAt.y;
    const far = Math.hypot(dx, dy);
    if (far >= 0.2) {
      const from = this.wakeAt;
      for (let n = 1; n <= Math.floor(far / 0.2); n++) {
        this.wakeAt = { x: from.x + (dx / far) * 0.2 * n, y: from.y + (dy / far) * 0.2 * n };
        this.wake.push({ ...this.wakeAt, dx: dx / far, dy: dy / far, start: t });
      }
    }
    if (this.wake.length && t - this.wake[0].start > WAKE_TIME) this.wake = this.wake.filter((w) => t - w.start <= WAKE_TIME);
    const want = this.mapCam;
    const follow = this.camFresh || Math.abs(want.y - this.cam.y) < 0.004 ? 1 : 1 - (this.mapScrolls ? 0.3 : 0.88) ** frames;
    this.cam = { x: want.x, y: this.cam.y + (want.y - this.cam.y) * follow };
    this.camFresh = false;
  }

  tickLevel(t, frames) {
    if (this.levelClose != null && t - this.levelClose >= CLOSE_TIME) return this.leaveLevel();
    const s = this.sheet;
    if (this.knockDue && !this.walk.length && !this.anim && Math.hypot(this.pdraw.x - s.ox - s.px, this.pdraw.y - s.oy - s.py) < 0.05) this.knockNow();
    this.teach();
    this.offerHelp();
    if (this.walk.length && !this.anim && t - this.lastStep > STEP_TIME) {
      this.lastStep = t;
      this.step();
    }
    if (this.anim && t - this.anim.start >= this.anim.duration) {
      const dir = this.bounced;
      this.bounced = null;
      if (dir) {
        // it has touched the boat: back it springs, and once it lies flat the tile that was to blame lights up
        this.refuse('crushed');
        this.anim = { from: this.anim.from, dir, start: t, from0: TOUCH_TURN, to: 1, duration: 0.32 };
        this.knock = { x: s.ox + s.px + DIRS[dir][0], y: s.oy + s.py + DIRS[dir][1], dx: 0, dy: 0, at: t + 0.32 };
      } else {
        this.anim = null;
        this.snapping = false;
      }
    }
    // the result card comes up a moment after the win, then its stars arrive one at a time
    const r = this.result;
    if (r && t >= r.at) {
      this.resultUp = true;
      const due = Math.min(r.stars, Math.max(0, Math.floor((t - r.at - 0.3) / 0.32) + 1));
      if (t - r.at >= 0.3 && due > this.starsShown) {
        this.starsShown = due;
        this.music.play(`sfx-star${due}`);
        this.light();
      }
    }
    this.moveView(frames);
    const k = 1 - 0.55 ** frames;
    this.pdraw.x += (this.sheet.ox + this.sheet.px - this.pdraw.x) * k;
    this.pdraw.y += (this.sheet.oy + this.sheet.py - this.pdraw.y) * k;
    if (this.shake > 0) this.shake -= 1;
  }
}
