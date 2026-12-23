import type { Lin } from '../logic/linear.ts';

/**
 * A proof that a formula F has no integer solution. It is a tree:
 *  - split:  every integer point satisfies `atom <= 0` or `1 - atom <= 0`, so refuting F in both cases refutes F;
 *  - bool:   the assumptions made on the way down already make F false;
 *  - farkas: adding up the listed assumptions, each times a positive number, gives `c <= 0` with c > 0.
 */
export type Proof =
  | { readonly k: 'split'; readonly atom: Lin; readonly yes: Proof; readonly no: Proof }
  | { readonly k: 'bool' }
  | { readonly k: 'farkas'; readonly use: readonly (readonly [index: number, times: bigint])[] };

export function size(p: Proof): number {
  return p.k === 'split' ? 1 + size(p.yes) + size(p.no) : 1;
}
