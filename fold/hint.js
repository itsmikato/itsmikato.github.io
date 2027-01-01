// The way on from where the boat is now, for whoever is stuck. Every fold makes the sheet smaller, so all
// ways to go on can be tried: what this says is always right, also in the middle of a try. Mirrors Hint.swift.
import { DIRS, at, fold, reachable } from './logic.js';

const isGoal = (s, [x, y]) => at(s, x, y)?.t === 'G';
const hasGoal = (s) => s.cells.some((row) => row.some((c) => c.t === 'G'));
const key = (s, rests) => `${s.w}|${s.cells.map((r) => r.map((c) => c.t).join('')).join('')}|${rests.map(([x, y]) => y * s.w + x).sort((a, b) => a - b)}`;

/**
 * { kind: 'free' } if the flag can be sailed to as it is; { kind: 'fold', x, y, dir, left } for the next fold of a
 * shortest way, with how many are left; { kind: 'lost' } if the flag is out of reach for good.
 */
export function wayOn(sheet) {
  const start = reachable(sheet);
  if (start.some((r) => isGoal(sheet, r))) return { kind: 'free' };
  const seen = new Set([key(sheet, start)]);
  let round = [{ s: sheet, rests: start, first: null }];
  for (let left = 1; round.length; left++) {
    const next = [];
    for (const { s, rests, first } of round) {
      for (const [x, y] of rests) {
        for (const dir of Object.keys(DIRS)) {
          const to = fold({ ...s, px: x, py: y }, dir);
          if (to.error || !hasGoal(to)) continue;
          const there = reachable(to);
          const step = first ?? { x, y, dir };
          if (there.some((r) => isGoal(to, r))) return { kind: 'fold', ...step, left };
          const k = key(to, there);
          if (seen.has(k)) continue;
          seen.add(k);
          next.push({ s: to, rests: there, first: step });
        }
      }
    }
    round = next;
  }
  return { kind: 'lost' };
}
