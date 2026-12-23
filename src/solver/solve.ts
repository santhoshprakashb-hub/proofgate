import { and, complement, or, type Formula } from '../logic/formula.ts';
import { key, num, sub, variable, type Lin } from '../logic/linear.ts';
import type { Proof } from '../kernel/proof.ts';
import { feasible } from './simplex.ts';

export type Answer =
  | { kind: 'none'; proof: Proof } // no integer point satisfies the formula
  | { kind: 'found'; point: Map<string, bigint> }
  | { kind: 'gave-up' };

type Point = ReadonlyMap<string, { n: bigint; d: bigint }>;

function satisfies(p: Point, e: Lin | undefined): boolean {
  if (!e) return true;
  let [n, d] = [e.k, 1n];
  for (const [x, c] of e.t) {
    const v = p.get(x);
    if (v) [n, d] = [n * v.d + c * v.n * d, d * v.d];
  }
  return n <= 0n;
}

class OutOfBudget extends Error {}

/** How much work a caller is ready to pay for. Shared between calls, it bounds a whole decision. */
export type Fuel = { left: number };

/**
 * Looks for an integer point that satisfies `f`. Case-splits on atoms, prunes with exact simplex,
 * and rounds fractions away by branching. Nothing here is trusted: a `none` answer carries a proof
 * that the kernel checks, and a `found` point can be plugged back into the formula.
 */
export function solve(f: Formula, fuel: Fuel = { left: 1_000 }, maxRoundings = 40): Answer {

  const visit = (g: Formula, assumed: readonly Lin[], roundings: number, seen?: Point): Proof | Map<string, bigint> => {
    if (fuel.left-- <= 0 || roundings > maxRoundings) throw new OutOfBudget();
    if (g.op === 'const' && !g.value) return { k: 'bool' };
    // The point found so far is still good if it happens to satisfy the newest assumption as well.
    let point = seen;
    if (!point || !satisfies(point, assumed.at(-1))) {
      const lp = feasible(assumed);
      if (!lp.feasible) return { k: 'farkas', use: lp.use };
      point = lp.point;
    }

    let atom = g.op === 'const' ? undefined : pick(g);
    if (!atom) {
      const gap = [...point].find(([, v]) => v.d !== 1n);
      if (!gap) return new Map([...point].map(([x, v]) => [x, v.n]));
      const [x, { n, d }] = gap;
      roundings++;
      atom = sub(variable(x), num(n >= 0n ? n / d : -((-n + d - 1n) / d))); // x <= floor(n/d)
    }
    const no = complement(atom);
    const yesSide = visit(assume(g, key(atom), key(no)), [...assumed, atom], roundings, point);
    if (yesSide instanceof Map) return yesSide;
    const noSide = visit(assume(g, key(no), key(atom)), [...assumed, no], roundings, point);
    if (noSide instanceof Map) return noSide;
    return { k: 'split', atom, yes: yesSide, no: noSide };
  };

  try {
    const r = visit(f, [], 0);
    return r instanceof Map ? { kind: 'found', point: r } : { kind: 'none', proof: r };
  } catch (e) {
    if (e instanceof OutOfBudget) return { kind: 'gave-up' };
    throw e;
  }
}

/** Forced atoms first (the other side closes at once), then the shortest disjunction. */
function pick(f: Formula): Lin | undefined {
  if (f.op === 'le') return f.e;
  if (f.op === 'const') return undefined;
  if (f.op === 'and') {
    const unit = f.xs.find((x) => x.op === 'le');
    if (unit?.op === 'le') return unit.e;
    return pick(f.xs.reduce((a, b) => (width(b) < width(a) ? b : a)));
  }
  return pick(f.xs[0]!);
}
const width = (f: Formula): number => (f.op === 'and' || f.op === 'or' ? f.xs.reduce((n, x) => n + width(x), 0) : 1);

function assume(f: Formula, yes: string, no: string): Formula {
  if (f.op === 'const') return f;
  if (f.op === 'le') {
    const k = key(f.e);
    return k === yes ? { op: 'const', value: true } : k === no ? { op: 'const', value: false } : f;
  }
  const xs = f.xs.map((x) => assume(x, yes, no));
  return f.op === 'and' ? and(...xs) : or(...xs);
}
