import { and, eq, ge, le, lt, ne, not, or, type Formula } from '../src/logic/formula.ts';
import { add, num, scale, sum, variable, type Lin } from '../src/logic/linear.ts';
import type { Random } from './random.ts';

const NAMES = ['a', 'b', 'c', 'd'];

/** Random conditions over up to four integers, zero or more, in the shapes the gate produces. */
export function randomFormula(r: Random, depth = 3): Formula {
  const linear = (): Lin => add(sum(NAMES.slice(0, r.int(1, 4)).map((x) => scale(variable(x), BigInt(r.int(-4, 4))))), num(r.int(-10, 10)));
  const build = (d: number): Formula => {
    if (d === 0 || r.chance(0.25)) return r.of([le, lt, eq, ne, ge])(linear(), num(0));
    if (r.chance(0.2)) return not(build(d - 1));
    return r.of([and, or])(...Array.from({ length: r.int(2, 4) }, () => build(d - 1)));
  };
  return and(...NAMES.map((x) => ge(variable(x), num(0))), build(depth));
}
