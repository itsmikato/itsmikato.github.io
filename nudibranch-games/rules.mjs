// rules.mjs – the cards and rules of "Field Guide", used by the test (test.mjs) and the printed cards (cards.mjs)
export const PLACES = ["anemone", "sponge", "algae", "sand", "cave", "open water"];
export const EACH = 6;                 // reef cards of each place
const [A, S, G, D, C, W] = [0, 1, 2, 3, 4, 5];
// what each trace needs, side by side in the reef. Every animal has a home (in all three of its traces);
// the other places overlap with other animals', so a trace alone doesn't tell who it is
export const SPECIES = [
    { name: "mint drifter",    home: W, traces: [[W, W, S], [W, G, A], [W, D, C]] },
    { name: "coral flame",     home: A, traces: [[A, A, D], [A, W, S], [A, G, C]] },
    { name: "lavender dancer", home: S, traces: [[S, S, C], [S, A, G], [S, W, D]] },
    { name: "leaf sleeper",    home: G, traces: [[G, G, W], [G, S, D], [G, W, C]] },
    { name: "sand ember",      home: D, traces: [[D, D, G], [D, A, S], [D, C, A]] },
    { name: "ink ghost",       home: C, traces: [[C, C, A], [C, S, W], [C, G, D]] },
];
export const RULES = { hand: 3, open: 3, size: 5, cover: "full", all: true, end: "round", extra: 0, market: 0 };
// points: 1, 3, 6, 10, 15, 21 for 1 to 6 different species, 1 for every further animal, 3 more for all three of one kind
export const points = (found) => {           // found: how many of each species
    const kinds = found.filter(Boolean).length, sum = found.reduce((a, b) => a + b, 0);
    return kinds * (kinds + 1) / 2 + (sum - kinds) + 3 * found.filter((n) => n === 3).length;
};
