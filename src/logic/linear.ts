/** Linear expressions over integer variables: c1*x1 + ... + cn*xn + k, in exact arithmetic. */
export type Lin = { readonly k: bigint; readonly t: ReadonlyMap<string, bigint> };

export const num = (k: bigint | number): Lin => ({ k: BigInt(k), t: new Map() });
export const variable = (name: string): Lin => ({ k: 0n, t: new Map([[name, 1n]]) });

export function add(a: Lin, b: Lin): Lin {
  const t = new Map(a.t);
  for (const [x, c] of b.t) {
    const s = (t.get(x) ?? 0n) + c;
    if (s === 0n) t.delete(x);
    else t.set(x, s);
  }
  return { k: a.k + b.k, t };
}

export function scale(a: Lin, c: bigint): Lin {
  if (c === 0n) return num(0);
  return { k: a.k * c, t: new Map([...a.t].map(([x, v]) => [x, v * c])) };
}

export const neg = (a: Lin): Lin => scale(a, -1n);
export const sub = (a: Lin, b: Lin): Lin => add(a, neg(b));
export const sum = (xs: readonly Lin[]): Lin => xs.reduce(add, num(0));
export const isConst = (a: Lin): boolean => a.t.size === 0;

export function evaluate(a: Lin, env: ReadonlyMap<string, bigint>): bigint {
  let r = a.k;
  for (const [x, c] of a.t) r += c * (env.get(x) ?? 0n);
  return r;
}

/** Two expressions have the same key exactly when they are the same expression. */
export function key(a: Lin): string {
  return [...a.t].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([x, c]) => `${c}*${x}`).concat(String(a.k)).join('+');
}
