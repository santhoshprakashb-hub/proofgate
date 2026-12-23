import type { Formula } from '../logic/formula.ts';
import type { Lin } from '../logic/linear.ts';
import type { Proof } from './proof.ts';

/** Proofs as plain JSON, so that another program can check them. See verifier/check.py. */
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const lin = (e: Lin): Json => ({ k: String(e.k), t: Object.fromEntries([...e.t].map(([x, c]) => [x, String(c)])) });
export const formulaJson = (f: Formula): Json =>
  f.op === 'const' ? f.value : f.op === 'le' ? { le: lin(f.e) } : { [f.op]: f.xs.map(formulaJson) };
export const proofJson = (p: Proof): Json =>
  p.k === 'bool' ? 'bool' : p.k === 'farkas' ? { add: p.use.map(([i, n]) => [i, String(n)]) } : { split: lin(p.atom), yes: proofJson(p.yes), no: proofJson(p.no) };
