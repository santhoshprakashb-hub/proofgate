/**
 * The trusted kernel. The solver is large and may be wrong; this file is small and decides alone
 * whether a proof counts. It searches for nothing: it walks the tree and does arithmetic.
 */
import { complement, type Formula } from '../logic/formula.ts';
import { add, key, num, scale, type Lin } from '../logic/linear.ts';
import type { Proof } from './proof.ts';

/** True only if `proof` shows that no integer assignment satisfies `f`. */
export function refutes(f: Formula, proof: Proof): boolean {
  return walk(f, proof, [], new Map());
}

function walk(f: Formula, p: Proof, assumed: readonly Lin[], known: ReadonlyMap<string, boolean>): boolean {
  switch (p.k) {
    case 'split': {
      const no = complement(p.atom);
      const branch = (holds: Lin, fails: Lin, next: Proof) =>
        walk(f, next, [...assumed, holds], new Map(known).set(key(fails), false).set(key(holds), true));
      return branch(p.atom, no, p.yes) && branch(no, p.atom, p.no);
    }
    case 'bool':
      return value(f, known) === false;
    case 'farkas': {
      let total: Lin = num(0);
      for (const [i, times] of p.use) {
        const e = assumed[i];
        if (e === undefined || times <= 0n) return false;
        total = add(total, scale(e, times));
      }
      return total.t.size === 0 && total.k > 0n;
    }
  }
}

/** Three-valued truth: undefined means the assumptions so far do not decide it. */
function value(f: Formula, known: ReadonlyMap<string, boolean>): boolean | undefined {
  if (f.op === 'const') return f.value;
  if (f.op === 'le') return known.get(key(f.e));
  const stop = f.op === 'or';
  let open = false;
  for (const x of f.xs) {
    const v = value(x, known);
    if (v === stop) return stop;
    if (v === undefined) open = true;
  }
  return open ? undefined : !stop;
}
