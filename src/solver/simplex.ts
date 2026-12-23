import type { Lin } from '../logic/linear.ts';

/** Exact fractions. Always reduced, denominator positive. */
type Q = readonly [bigint, bigint];
const ZERO: Q = [0n, 1n];
const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a; b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
};
const q = (n: bigint, d = 1n): Q => {
  if (d < 0n) { n = -n; d = -d; }
  if (d === 1n) return [n, 1n];
  const g = gcd(n, d);
  return g === 1n ? [n, d] : [n / g, d / g];
};
const qadd = (a: Q, b: Q) => (a[1] === 1n && b[1] === 1n ? ([a[0] + b[0], 1n] as Q) : q(a[0] * b[1] + b[0] * a[1], a[1] * b[1]));
const qmul = (a: Q, b: Q) => (a[1] === 1n && b[1] === 1n ? ([a[0] * b[0], 1n] as Q) : q(a[0] * b[0], a[1] * b[1]));
const qdiv = (a: Q, b: Q) => q(a[0] * b[1], a[1] * b[0]);
const qneg = (a: Q): Q => [-a[0], a[1]];
const less = (a: Q, b: Q) => a[0] * b[1] < b[0] * a[1];

export type Feasible = { feasible: true; point: Map<string, { n: bigint; d: bigint }> };
export type Conflict = { feasible: false; use: [index: number, times: bigint][] };

/**
 * Is there a rational point with every e_i <= 0? If not, returns multipliers that add the
 * constraints up to a contradiction (Farkas' lemma), ready for the kernel to check.
 *
 * General simplex after Dutertre and de Moura (2006), with one slack variable per constraint and
 * Bland's rule, so it always stops. Slacks have only upper bounds: s_i <= -k_i.
 */
export function feasible(constraints: readonly Lin[]): Feasible | Conflict {
  const names: string[] = [];
  const index = new Map<string, number>();
  for (const e of constraints) for (const x of e.t.keys()) if (!index.has(x)) { index.set(x, names.length); names.push(x); }
  const n = names.length;
  const bound = (v: number): Q | undefined => (v < n ? undefined : q(-constraints[v - n]!.k));

  const rows = new Map<number, Map<number, Q>>(); // basic variable -> its nonbasic combination
  const at: Q[] = Array.from({ length: n + constraints.length }, () => ZERO);
  constraints.forEach((e, i) => rows.set(n + i, new Map([...e.t].map(([x, c]) => [index.get(x)!, q(c)]))));

  for (;;) {
    let basic = -1;
    for (const v of rows.keys()) {
      const u = bound(v);
      if (u && less(u, at[v]!) && (basic < 0 || v < basic)) basic = v;
    }
    if (basic < 0) {
      const point = new Map<string, { n: bigint; d: bigint }>();
      names.forEach((x, i) => point.set(x, { n: at[i]![0], d: at[i]![1] }));
      return { feasible: true, point };
    }
    const row = rows.get(basic)!;
    let enter = -1;
    for (const [v, a] of row) {
      const u = bound(v);
      const canMove = a[0] > 0n || !u || less(at[v]!, u);
      if (canMove && (enter < 0 || v < enter)) enter = v;
    }
    if (enter < 0) return { feasible: false, use: multipliers(basic, row, n) };
    pivot(rows, at, basic, enter, bound(basic)!);
  }
}

function multipliers(basic: number, row: ReadonlyMap<number, Q>, n: number): [number, bigint][] {
  const parts: [number, Q][] = [[basic - n, [1n, 1n]], ...[...row].map(([v, a]): [number, Q] => [v - n, qneg(a)])];
  const common = parts.reduce((m, [, [, d]]) => (m / gcd(m, d)) * d, 1n);
  const ints = parts.map(([i, [a, d]]): [number, bigint] => [i, a * (common / d)]);
  const g = ints.reduce((m, [, t]) => gcd(m, t), 0n);
  return ints.map(([i, t]): [number, bigint] => [i, t / g]).sort((a, b) => a[0] - b[0]);
}

function pivot(rows: Map<number, Map<number, Q>>, at: Q[], leave: number, enter: number, target: Q): void {
  const row = rows.get(leave)!;
  const a = row.get(enter)!;
  const step = qdiv(qadd(target, qneg(at[leave]!)), a);
  at[leave] = target;
  at[enter] = qadd(at[enter]!, step);
  for (const [v, r] of rows) if (v !== leave && r.has(enter)) at[v] = qadd(at[v]!, qmul(r.get(enter)!, step));

  const fresh = new Map<number, Q>([[leave, qdiv([1n, 1n], a)]]);
  for (const [v, c] of row) if (v !== enter) fresh.set(v, qneg(qdiv(c, a)));
  rows.delete(leave);
  for (const r of rows.values()) {
    const c = r.get(enter);
    if (!c) continue;
    r.delete(enter);
    for (const [v, d] of fresh) {
      const s = qadd(r.get(v) ?? ZERO, qmul(c, d));
      if (s[0] === 0n) r.delete(v);
      else r.set(v, s);
    }
  }
  rows.set(enter, fresh);
}
