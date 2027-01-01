// Leaf island, the one island of this demo, and its colours. Mirrors Worlds.swift and Theme.swift in the iPhone app,
// which carries the whole journey. The map itself comes from there (leaf.js).
import { LEAF } from './leaf.js';
import { LEVELS } from './levels.js';
import { parseLevel, solve } from './logic.js';

// Ink on paper: a dark for words, a light for buttons and cards, and one soft accent.
export const COVER = { dark: '#202946', light: '#fffefa', accent: '#db4a34' };
export const GRASS = { dark: '#0b321c', light: '#f7f9ed', accent: '#8fb59b' };

/** a colour with some of it taken away: '#rrggbb' at opacity `a` */
export function fade(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// `par` is the fewest folds the solver needs; the pinwheels are measured against it.
export const levels = LEVELS.slice(0, LEAF.spots.length).map((l) => ({
  name: l.name,
  hint: l.iosHint || l.touchHint || l.hint || '',
  intro: l.intro || '',
  par: solve(parseLevel(l.rows), 8)?.path.length ?? 1,
  rows: l.rows,
}));

// A stop is a place the boat can stand on the map: { kind: 'entry' | 'level' | 'exit', level, x, y }.
const nodes = [
  { kind: 'entry', x: LEAF.entry[0], y: LEAF.entry[1] },
  ...LEAF.spots.map(([x, y], level) => ({ kind: 'level', level, x, y })),
  { kind: 'exit', x: LEAF.exit[0], y: LEAF.exit[1] },
];
const EXIT = nodes.length - 1;
const named = (name) => (name === 'in' ? 0 : name === 'out' ? EXIT : Number(name));
const STEPS = { l: [-1, 0], r: [1, 0], u: [0, -1], d: [0, 1] };

export const island = {
  ...LEAF,
  title: 'leaf island',
  palette: GRASS,
  nodes,
  exitNode: EXIT,
  /** every road with its tiles, from its first stop to its second */
  edges: LEAF.roads.map(([from, to, steps]) => {
    const a = named(from);
    let { x, y } = nodes[a];
    const pts = [{ x, y }, ...[...steps].map((s) => ({ x: (x += STEPS[s][0]), y: (y += STEPS[s][1]) }))];
    return { a, b: named(to), pts };
  }),
  /** how many pinwheels open the binoculars: three quarters of them, rounded up */
  glassAt: Math.floor((levels.length * 9 + 3) / 4),
};

/** the stop a level lies at */
export const nodeOf = (level) => level + 1;
export const neighbours = (i) => island.edges.flatMap((e) => (e.a === i ? [e.b] : e.b === i ? [e.a] : []));

/** The tiles to sail over from one stop to a neighbouring one. */
export function roadBetween(a, b) {
  const e = island.edges.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
  return e ? (e.a === a ? e.pts : [...e.pts].reverse()) : null;
}
