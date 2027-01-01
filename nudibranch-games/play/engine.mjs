// engine.mjs – one game of "Field Guide", without any drawing: used by the table (index.html) and checked by check.mjs
import { PLACES, EACH, SPECIES, RULES, points } from "../rules.mjs";
export { PLACES, SPECIES, points };
const at = (x, y) => `${x},${y}`, SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const shuffle = (a, rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function newGame(players, rnd = Math.random) {
    const deck = shuffle(PLACES.flatMap((_, p) => Array.from({ length: EACH }, (_, k) => ({ id: `place-${p}-${k}`, p }))), rnd);
    const stack = shuffle(SPECIES.flatMap((s, i) => s.traces.map((need, k) => ({ id: `${i}-${k}`, kind: i, need }))), rnd);
    const s = { rnd, deck, stack, open: stack.splice(-RULES.open), reef: new Map(), players: players.map((p) => ({ ...p, hand: deck.splice(-RULES.hand), found: [] })), turn: 0, moves: 0, over: false };
    s.start = Math.floor(rnd() * players.length); s.turn = s.start; s.reef.set(at(0, 0), { x: 0, y: 0, card: deck.pop() });
    return s;
}
export const box = (s) => { const c = [...s.reef.values()]; return { x0: Math.min(...c.map((o) => o.x)), x1: Math.max(...c.map((o) => o.x)), y0: Math.min(...c.map((o) => o.y)), y1: Math.max(...c.map((o) => o.y)) }; };
/* where a card of place p may go */
export function spots(s, p) {
    if (s.reef.size === RULES.size ** 2) return [...s.reef.values()].filter((o) => o.card.p !== p).map(({ x, y }) => ({ x, y, over: true }));
    const b = box(s), out = new Map();
    for (const o of s.reef.values()) for (const [dx, dy] of SIDES) {
        const x = o.x + dx, y = o.y + dy; if (s.reef.has(at(x, y))) continue;
        if (Math.max(b.x1, x) - Math.min(b.x0, x) >= RULES.size || Math.max(b.y1, y) - Math.min(b.y0, y) >= RULES.size) continue;
        out.set(at(x, y), { x, y });
    }
    return [...out.values()];
}
/* the traces a card of place p finds at x, y: [{ trace, cells }], cells = the three cards */
export function finds(s, p, x, y, open = s.open) {
    const place = (a, b) => (a === x && b === y ? p : s.reef.get(at(a, b))?.card.p), next = (a, b) => SIDES.map(([dx, dy]) => [a + dx, b + dy]).filter(([u, v]) => (u !== x || v !== y) && place(u, v) !== undefined);
    const threes = [], near = next(x, y);
    near.forEach((a, i) => { near.slice(i + 1).forEach((b) => threes.push([a, b])); next(...a).forEach((b) => threes.push([a, b])); });
    return open.flatMap((trace) => {
        const want = [...trace.need].sort().join(), hit = threes.find((t) => [p, ...t.map((c) => place(...c))].sort().join() === want);
        return hit ? [{ trace, cells: [[x, y], ...hit] }] : [];
    });
}
export const count = (pl) => SPECIES.map((_, i) => pl.found.filter((t) => t.kind === i).length);
export const score = (pl) => points(count(pl));
/* lay card number i of the player whose turn it is; says what happened */
export function play(s, i, x, y) {
    const me = s.players[s.turn], card = me.hand[i];
    if (s.over || !card || !spots(s, card.p).some((c) => c.x === x && c.y === y)) throw new Error("not a move");
    const got = finds(s, card.p, x, y), who = s.turn;
    me.hand.splice(i, 1); s.reef.set(at(x, y), { x, y, card }); s.moves++;
    for (const { trace } of got) { me.found.push(trace); const n = s.open.indexOf(trace), fresh = s.stack.pop(); if (fresh) s.open[n] = fresh; else s.open.splice(n, 1); }
    const drawn = s.deck.pop(); if (drawn) me.hand.push(drawn);
    s.turn = (s.turn + 1) % s.players.length;
    if (!s.open.length || (!s.stack.length && s.turn === s.start) || !s.players[s.turn].hand.length) s.over = true;
    return { who, card, x, y, got, drawn };
}
/* a computer player: finds what it can; otherwise prepares its own next card without helping the others much */
export function think(s) {
    const me = s.players[s.turn]; let moves = [];
    me.hand.forEach((card, i) => { if (me.hand.findIndex((c) => c.p === card.p) === i) for (const c of spots(s, card.p)) moves.push({ i, p: card.p, ...c, n: finds(s, card.p, c.x, c.y).length }); });
    const best = Math.max(...moves.map((m) => m.n)); moves = shuffle(moves.filter((m) => m.n === best), s.rnd).slice(0, 24);
    let top = null;
    for (const m of moves) {
        const k = at(m.x, m.y), was = s.reef.get(k), rest = s.open.filter((t) => !finds(s, m.p, m.x, m.y).some((f) => f.trace === t)), left = me.hand.filter((_, i) => i !== m.i).map((c) => c.p);
        s.reef.set(k, { x: m.x, y: m.y, card: { p: m.p } }); let v = s.rnd() * 0.5;
        for (let p = 0; p < PLACES.length; p++) if (spots(s, p).some((c) => finds(s, p, c.x, c.y, rest).length)) v += (left.includes(p) ? 1.5 : 0) - 1;
        if (was) s.reef.set(k, was); else s.reef.delete(k);
        if (!top || v > top.v) top = { ...m, v };
    }
    return top;
}
