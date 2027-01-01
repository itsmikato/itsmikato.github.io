// Things on a sheet that need a word of explanation the first time they turn up.
// Mirrors Tutorial.swift, for the pieces that lie on leaf island.

// `demo` is a one-row sheet that shows what the element does, for the little film on its card:
// the boat stands at P, the `dir` side is folded over it, and the boat goes on to the goal.
// `refused` is a fold that is tried first and does not go.
export const ELEMENTS = [
  {
    id: 'wall',
    title: 'mountain',
    text: 'the boat cannot cross a mountain. fold blank paper onto it and it is covered.',
    demo: { rows: '..P#G', dir: 'left' },
    mark: '#',
  },
  {
    id: 'hole',
    title: 'hole',
    text: 'paper folded onto a hole makes a floor. a hole folded onto something works as a window: what lies under it shows through.',
    demo: { rows: '..P_G', dir: 'left' },
    mark: '_',
  },
  {
    id: 'pin',
    title: 'pin',
    text: 'a pin holds the sheet to the desk. the side of the sheet with a pin on it cannot be folded.',
    demo: { rows: 'o.P_G', dir: 'right', refused: 'left' },
    mark: 'o',
  },
];

export const elementById = (id) => ELEMENTS.find((e) => e.id === id) || null;

/** whether a level has this element on it */
export const appears = (el, rows) => rows.some((row) => row.includes(el.mark));
