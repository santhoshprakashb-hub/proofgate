import { add, evaluate, isConst, key, neg, num, sub, type Lin } from './linear.ts';

/** Quantifier-free formulas. The only atom is `e <= 0`; everything else is built from it. */
export type Formula =
  | { readonly op: 'const'; readonly value: boolean }
  | { readonly op: 'le'; readonly e: Lin }
  | { readonly op: 'and' | 'or'; readonly xs: readonly Formula[] };

export const TRUE: Formula = { op: 'const', value: true };
export const FALSE: Formula = { op: 'const', value: false };

/** Over the integers, not (e <= 0) is e >= 1, which is 1 - e <= 0. */
export const complement = (e: Lin): Lin => add(neg(e), num(1));

/**
 * e <= 0 as an atom. A common factor g is divided out and the constant rounded up, which keeps
 * exactly the same integer solutions: 2x - 2y - 1 <= 0 is x - y <= 0.
 */
export function leZero(e: Lin): Formula {
  if (isConst(e)) return e.k <= 0n ? TRUE : FALSE;
  let g = 0n;
  for (const c of e.t.values()) for (let a = g, b = c < 0n ? -c : c; ; [a, b] = [b, a % b]) if (b === 0n) { g = a; break; }
  if (g === 1n) return { op: 'le', e };
  const k = e.k > 0n ? (e.k + g - 1n) / g : e.k / g; // round up; BigInt division truncates toward zero
  return { op: 'le', e: { k, t: new Map([...e.t].map(([x, c]) => [x, c / g])) } };
}

function join(op: 'and' | 'or', xs: readonly Formula[]): Formula {
  const stop = op === 'or'; // the value that decides the whole formula
  const out: Formula[] = [];
  for (const x of xs) {
    if (x.op === 'const') {
      if (x.value === stop) return x;
    } else if (x.op === op) out.push(...x.xs);
    else out.push(x);
  }
  if (out.length === 0) return stop ? FALSE : TRUE;
  return out.length === 1 ? out[0]! : { op, xs: out };
}

export const and = (...xs: Formula[]): Formula => join('and', xs);
export const or = (...xs: Formula[]): Formula => join('or', xs);

export function not(f: Formula): Formula {
  switch (f.op) {
    case 'const': return f.value ? FALSE : TRUE;
    case 'le': return leZero(complement(f.e));
    case 'and': return or(...f.xs.map(not));
    case 'or': return and(...f.xs.map(not));
  }
}

export const le = (a: Lin, b: Lin): Formula => leZero(sub(a, b));
export const lt = (a: Lin, b: Lin): Formula => leZero(add(sub(a, b), num(1)));
export const ge = (a: Lin, b: Lin): Formula => le(b, a);
export const gt = (a: Lin, b: Lin): Formula => lt(b, a);
export const eq = (a: Lin, b: Lin): Formula => and(le(a, b), le(b, a));
export const ne = (a: Lin, b: Lin): Formula => or(lt(a, b), lt(b, a));
export const iff = (a: Formula, b: Formula): Formula => or(and(a, b), and(not(a), not(b)));

export function holds(f: Formula, env: ReadonlyMap<string, bigint>): boolean {
  switch (f.op) {
    case 'const': return f.value;
    case 'le': return evaluate(f.e, env) <= 0n;
    case 'and': return f.xs.every((x) => holds(x, env));
    case 'or': return f.xs.some((x) => holds(x, env));
  }
}

export function variables(f: Formula, into = new Set<string>()): Set<string> {
  if (f.op === 'le') for (const x of f.e.t.keys()) into.add(x);
  if (f.op === 'and' || f.op === 'or') f.xs.forEach((x) => variables(x, into));
  return into;
}

/** The same text for the same formula. */
export function text(f: Formula): string {
  if (f.op === 'const') return String(f.value);
  return f.op === 'le' ? `${key(f.e)}<=0` : `${f.op}(${f.xs.map(text).join(',')})`;
}
