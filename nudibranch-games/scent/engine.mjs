// engine.mjs – one game of "Scent", without any drawing: used by the table (index.html) and checked by check.mjs
import { PLACES, EACH, SPECIES } from "../rules.mjs";
export { PLACES, SPECIES };
export const SIZE = 4, ROCKS = [5, 11], DEEP = 12;         // fields 0 to 15 from top left; the last row is the deep
const FIRST = [7, 12, 14];                                  // where the first three animals wait, spread out so they don't block each other
export const RULES = { hand: 3, out: 3, swim: 2, far: 2, deep: 1 };
const FIELDS = Array.from({ length: 16 }, (_, i) => i).filter((i) => !ROCKS.includes(i)), EDGE = FIELDS.filter((i) => i % 4 === 0 || i % 4 === 3 || i < 4 || i >= 12);
export const NEXT = Array.from({ length: 16 }, (_, i) => (ROCKS.includes(i) ? [] : [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [i % 4 + dx, (i >> 2) + dy]).filter(([x, y]) => x >= 0 && y >= 0 && x < 4 && y < 4 && !ROCKS.includes(y * 4 + x)).map(([x, y]) => y * 4 + x)));
/* DIST[a][b]: steps from a to b around the rocks */
export const DIST = NEXT.map((_, a) => { const d = Array(16).fill(99), todo = [a]; d[a] = 0; for (const c of todo) for (const n of NEXT[c]) if (d[n] === 99) { d[n] = d[c] + 1; todo.push(n); } return d; });
const shuffle = (a, rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function newGame(players, rnd = Math.random) {
    const deck = shuffle(PLACES.flatMap((_, p) => Array.from({ length: EACH }, (_, k) => ({ id: `place-${p}-${k}`, p }))), rnd);
    const stack = shuffle(SPECIES.flatMap((s, kind) => [0, 1, 2].map((k) => ({ id: `${kind}-${k}`, kind, eats: s.home }))), rnd);
    const s = { rnd, deck, gone: [], stack, food: Array(16).fill(null), animals: [], players: players.map((p, i) => ({ ...p, hand: deck.splice(-RULES.hand), found: [], deep: 0, at: [0, 3, 1, 2][i] })), moves: 0, over: false };
    s.start = Math.floor(rnd() * players.length); s.turn = s.start; for (const f of FIRST) s.animals.push(Object.assign(s.stack.pop(), { at: f }));
    return s;
}
/* a new animal comes in at the free edge field that is furthest from all divers */
function enter(s) {
    if (!s.stack.length) return null; const a = s.stack.pop(), free = EDGE.filter((f) => !s.animals.some((o) => o.at === f) && s.food[f]?.p !== a.eats), far = (f) => Math.min(...s.players.map((p) => DIST[p.at][f])), top = Math.max(...free.map(far));
    const best = free.filter((f) => far(f) === top); a.at = best[Math.floor(s.rnd() * best.length)]; s.animals.push(a); return a;
}
/* fields where food p may be laid: no animal on it, not the same food again, two steps away from everyone who eats it.
   Food that lies stays there; only when no other field is left, a card may go on top (without this, games never end) */
export const spots = (s, p) => { const all = fits(s, p), free = all.filter((f) => !s.food[f]); return free.length ? free : all; };
const fits = (s, p) => FIELDS.filter((f) => s.food[f]?.p !== p && s.animals.every((a) => a.at !== f && (a.eats !== p || DIST[a.at][f] >= RULES.far)));
export const swims = (s, who = s.turn) => FIELDS.filter((f) => DIST[s.players[who].at][f] <= RULES.swim);
export const stuck = (s) => s.players[s.turn].hand.every((c) => !spots(s, c.p).length);
/* where an animal may crawl now: one field towards the nearest food it likes, [] = it stays */
export function smells(s, a) {
    const own = FIELDS.filter((f) => s.food[f]?.p === a.eats); if (!own.length) return []; const near = Math.min(...own.map((f) => DIST[a.at][f]));
    return NEXT[a.at].filter((n) => own.some((f) => DIST[a.at][f] === near && DIST[n][f] === near - 1) && !s.animals.some((o) => o !== a && o.at === n));
}
/* who finds an animal at field f: the nearest diver, then the one whose turn it is, then in turn order */
export const finder = (s, f) => s.players.map((p, i) => [DIST[p.at][f], (i - s.turn + s.players.length) % s.players.length, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0][2];
/* one turn in three parts: lay and swim, every animal crawls (oldest first), end the turn */
export function lay(s, i, f, to) {
    const me = s.players[s.turn], card = me.hand[i]; if (s.over || !swims(s).includes(to)) throw new Error("not a move");
    if (f === null) { if (!stuck(s)) throw new Error("not stuck"); s.gone.push(...me.hand.splice(0)); }
    else { if (!card || !spots(s, card.p).includes(f)) throw new Error("not a move"); me.hand.splice(i, 1); if (s.food[f]) s.gone.push(s.food[f]); s.food[f] = card; }
    me.at = to; return [...s.animals];
}
export function crawl(s, a, to) {
    if (!smells(s, a).includes(to)) throw new Error("not a way"); a.at = to; if (s.food[to]?.p !== a.eats) return null;
    const who = finder(s, to); s.gone.push(s.food[to]); s.food[to] = null; s.animals.splice(s.animals.indexOf(a), 1); s.players[who].found.push(a); const deep = to >= DEEP; if (deep) s.players[who].deep++;
    return { who, at: to, deep };
}
export function end(s) {
    const me = s.players[s.turn], fresh = []; while (me.hand.length < RULES.hand) { if (!s.deck.length) break; me.hand.push(s.deck.pop()); }
    while (s.animals.length < RULES.out && s.stack.length) fresh.push(enter(s));
    s.moves++; s.turn = (s.turn + 1) % s.players.length; if (!s.animals.length || ((!s.stack.length || !s.deck.length) && s.turn === s.start)) s.over = true;
    return fresh;
}
export const count = (pl) => SPECIES.map((_, i) => pl.found.filter((t) => t.kind === i).length);
const worth = (n) => { const k = n.filter(Boolean).length, sum = n.reduce((a, b) => a + b, 0); return k * (k + 1) / 2 + sum - k + 3 * n.filter((v) => v === 3).length; };
export const score = (pl) => worth(count(pl)) + RULES.deep * pl.deep;

/* a computer player: tries every move in its head; plan = how much it cares about animals still on their way,
   slip = how often it misses the best move */
const gain = (pl, a, f) => { const n = count(pl), was = worth(n); n[a.kind]++; return worth(n) - was + (f >= DEEP ? RULES.deep : 0); };
function value(s, me, plan) {
    let v = 0; if (!plan) return 0;
    for (const a of s.animals) {
        let best = 99, goal = -1; for (const f of FIELDS) if (s.food[f]?.p === a.eats && DIST[a.at][f] < best) { best = DIST[a.at][f]; goal = f; }
        if (goal < 0) { v -= 0.05 * DIST[s.players[me].at][a.at]; continue; }
        const mine = DIST[s.players[me].at][goal], other = Math.min(...s.players.map((p, i) => (i === me ? 99 : DIST[p.at][goal]))), sure = Math.max(0, Math.min(1, 0.5 + 0.2 * (other - mine) + (best % s.players.length === 0 ? 0.15 : 0)));
        v += plan * (sure * gain(s.players[me], a, goal) - (1 - sure) * 1.5) / (1 + 0.25 * best);
    }
    return v;
}
export function think(s, plan = 0.8, slip = 0.2) {
    const me = s.turn, pl = s.players[me], home = pl.at, moves = []; if (stuck(s)) return { i: -1, f: null, to: home };
    const kinds = pl.hand.map((c, i) => [c, i]).filter(([c], i) => pl.hand.findIndex((o) => o.p === c.p) === i);
    for (const [card, i] of kinds) for (const f of spots(s, card.p)) {
        const was = s.food[f]; s.food[f] = card;
        for (const to of swims(s)) {
            pl.at = to; let v = s.rnd() * slip; const real = { food: s.food, animals: s.animals }; s.food = [...s.food]; s.animals = s.animals.map((a) => ({ ...a }));
            for (const a of [...s.animals]) { const w = smells(s, a); if (!w.length) continue; a.at = w[0]; if (s.food[a.at]?.p !== a.eats) continue; const who = finder(s, a.at), g = gain(s.players[who], a, a.at); v += who === me ? g : -g / (s.players.length - 1); s.food[a.at] = null; s.animals.splice(s.animals.indexOf(a), 1); }
            v += value(s, me, plan); Object.assign(s, real); pl.at = home; moves.push({ i, f, to, v });
        }
        s.food[f] = was;
    }
    return moves.reduce((a, b) => (b.v > a.v ? b : a));
}
/* which way, when an animal could go two: the one that ends nearer to me */
export const choose = (s, ways) => ways.reduce((a, b) => (DIST[s.players[s.turn].at][b] < DIST[s.players[s.turn].at][a] ? b : a));
