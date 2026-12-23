import { init, type Arith, type Bool } from 'z3-solver';
import { describe, expect, it } from 'vitest';
import { randomFormula } from '../bench/formulas.ts';
import { Random } from '../bench/random.ts';
import { refutes } from '../src/kernel/check.ts';
import type { Proof } from '../src/kernel/proof.ts';
import { and, eq, holds, le, lt, or, type Formula } from '../src/logic/formula.ts';
import { add, num, scale, sub, variable } from '../src/logic/linear.ts';
import { solve } from '../src/solver/solve.ts';

const [x, y] = [variable('x'), variable('y')];

describe('solver', () => {
  it('knows that no integer is strictly between 0 and 1', () => {
    const f = and(lt(num(0), scale(x, 2n)), lt(scale(x, 2n), num(2)));
    const a = solve(f);
    expect(a.kind).toBe('none');
    if (a.kind === 'none') expect(refutes(f, a.proof)).toBe(true);
  });

  it('needs case splits and arithmetic together', () => {
    const f = and(or(eq(x, num(1)), eq(x, num(4))), eq(y, add(x, num(3))), lt(y, num(4)));
    expect(solve(f).kind).toBe('none');
    expect(solve(and(or(eq(x, num(1)), eq(x, num(4))), eq(y, add(x, num(3))))).kind).toBe('found');
  });

  it('gives up rather than guess', () => {
    expect(solve(and(le(num(0), x), eq(scale(x, 3n), add(scale(y, 3n), num(1)))), { left: 3 }).kind).not.toBe('found');
  });

  it('agrees with Z3 on random formulas, and every proof and point checks out', async () => {
    const { Context } = await init();
    const { Solver, Int, And, Or, Bool } = Context('main');
    const translate = (f: Formula): Bool<'main'> => {
      if (f.op === 'const') return Bool.val(f.value);
      if (f.op === 'le') return [...f.e.t].reduce<Arith<'main'>>((s, [v, c]) => s.add(Int.const(v).mul(Int.val(c))), Int.val(f.e.k)).le(0);
      const xs = f.xs.map(translate);
      return f.op === 'and' ? And(...xs) : Or(...xs);
    };
    const r = new Random(11);
    let gaveUp = 0;
    for (let i = 0; i < 400; i++) {
      const f = randomFormula(r);
      const a = solve(f);
      if (a.kind === 'gave-up') { gaveUp++; continue; }
      if (a.kind === 'none') expect(refutes(f, a.proof)).toBe(true);
      else expect(holds(f, a.point)).toBe(true);
      const z = new Solver();
      z.add(translate(f));
      expect(await z.check()).toBe(a.kind === 'none' ? 'unsat' : 'sat');
    }
    expect(gaveUp).toBeLessThan(40);
  }, 60_000);
});

describe('kernel', () => {
  const f = and(le(x, num(3)), le(num(5), x));
  const honest = (() => { const a = solve(f); if (a.kind !== 'none') throw new Error('expected a proof'); return a.proof; })();

  it('accepts the honest proof', () => expect(refutes(f, honest)).toBe(true));

  it('rejects forgeries', () => {
    const forged: Proof[] = [
      { k: 'bool' },
      { k: 'farkas', use: [] },
      { k: 'farkas', use: [[0, 1n]] },
      { k: 'split', atom: sub(x, num(3)), yes: { k: 'bool' }, no: { k: 'bool' } },
      { k: 'split', atom: sub(x, num(3)), yes: { k: 'farkas', use: [[0, -1n]] }, no: { k: 'bool' } },
    ];
    for (const p of forged) expect(refutes(f, p)).toBe(false);
  });

  it('never accepts a refutation of something that has a solution', () => {
    const r = new Random(5);
    const proofs: Proof[] = [honest];
    let tried = 0;
    for (let i = 0; i < 600; i++) {
      const g = randomFormula(r);
      const a = solve(g);
      if (a.kind === 'none') proofs.push(a.proof);
      if (a.kind === 'found') for (const p of proofs.slice(-30)) { tried++; expect(refutes(g, p)).toBe(false); }
    }
    expect(tried).toBeGreaterThan(3000);
  });
});
