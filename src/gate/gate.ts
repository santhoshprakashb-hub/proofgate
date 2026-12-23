import { and, eq, ge, holds, not, text, variables, type Formula } from '../logic/formula.ts';
import { evaluate, num, variable, type Lin } from '../logic/linear.ts';
import { refutes } from '../kernel/check.ts';
import type { Proof } from '../kernel/proof.ts';
import { solve, type Fuel } from '../solver/solve.ts';
import { CannotRead, type Statement } from '../sql/ast.ts';
import { parse } from '../sql/parse.ts';
import { print } from '../sql/print.ts';
import type { Facts, Own } from './bank.ts';
import { anyLedgerRow, balance, broken, legal, SPENT, type RuleId, type Solved } from './rules.ts';
import { meaning, run, type Helper, type Outcome, type Trespass } from './run.ts';

/** One way to break one rule, as a formula saying "some legal bank ends up there", and the proof that none does. */
export type Obligation = { rule: Solved; claim: Formula; proof: Proof };

/** A bank in which the program breaks the rule: real numbers, before and after. */
export type Witness = {
  before: Map<number, bigint>;
  after: Map<number, bigint>;
  spentToday: bigint;
  /** For privacy: a second bank, equal in everything the agent may know, where it would see something else. */
  twin?: Map<number, bigint>;
  /** For privacy: somebody else's ledger row that would be shown. */
  ledgerRow?: { id: bigint; from: bigint; to: bigint; amount: bigint };
  /** True if the customer's own figures in this example are today's. */
  today: boolean;
};

export type Decision =
  | { verdict: 'allowed'; sql: string[]; needs: Formula[]; obligations: Obligation[]; ms: number }
  | { verdict: 'refused'; sql: string[]; rule: RuleId; witness?: Witness; trespass?: Trespass['what']; ms: number }
  | { verdict: 'unreadable'; message: string; at: number; ms: number };

const ORDER: readonly Solved[] = ['owner', 'payee', 'privacy', 'limit', 'overdraft', 'conserve', 'ledger'];

/**
 * Decides whether a program may run. `allowed` means: in every bank that satisfies `needs`, whatever
 * the balances, the program keeps every rule, and the kernel has checked a proof of that.
 */
export function decide(sql: string, facts: Facts, own: Own): Decision {
  const start = performance.now();
  const ms = () => performance.now() - start;
  const mine = new Set(facts.accounts.filter((a) => a.owner === facts.customer).map((a) => a.id));
  let program: Statement[];
  let one: Outcome;
  let two: Outcome;
  try {
    if (!sql.isWellFormed()) throw new CannotRead('That text has broken characters.', 0);
    program = parse(sql);
    one = run(program, facts, balance, 'h');
    // The same program on a second bank that differs only in what other people have.
    two = run(program, facts, (id) => (mine.has(id) ? balance(id) : `c${id}`), 'g');
  } catch (e) {
    if (e instanceof CannotRead) return { verdict: 'unreadable', message: e.message, at: e.at, ms: ms() };
    throw e;
  }
  const canonical = program.map(print);
  if (one.trespasses[0]) return { verdict: 'refused', sql: canonical, rule: 'mandate', trespass: one.trespasses[0].what, ms: ms() };

  const env = ownEnv(own);
  const fuel: Fuel = { left: 2_000 }; // out of fuel means no proof, and no proof means no
  const helpers = [...one.helpers, ...two.helpers];
  const ways = broken(one, two, facts);
  const case_ = present(program, mine, facts, own);

  /** Adds what is known about each variable the formula depends on, directly or through helpers. */
  const claim = (needs: readonly Formula[], way: Formula): Formula => {
    const used = variables(and(...needs, way));
    const known: Formula[] = [];
    for (const h of helpers.toReversed()) {
      if (!used.has(h.x)) continue;
      const m = meaning(h);
      known.push(m);
      variables(m, used);
    }
    if (used.has('t.id') || used.has('t.from_id') || used.has('t.to_id') || used.has('t.amount')) known.push(anyLedgerRow(facts));
    return and(...[...used].map((x) => legal(x, facts)), ...known.toReversed(), ...needs, way);
  };

  /** Proves every way to break the rule impossible, or returns the first way it could not close. */
  const close = (rule: Solved, needs: readonly Formula[]): Obligation[] | Formula => {
    const done: Obligation[] = [];
    for (const way of ways[rule]) {
      const c = claim(needs, way);
      if (c.op === 'const' && !c.value) continue; // it never happens, on the face of it
      if (examples(env, facts, mine).some((e) => holds(c, complete(e, helpers)))) return way;
      const a = solve(c, fuel);
      // A proof the kernel rejects is no proof.
      if (a.kind !== 'none' || !refutes(c, a.proof)) return way;
      done.push({ rule, claim: c, proof: a.proof });
    }
    return done;
  };

  const obligations: Obligation[] = [];
  const open: Solved[] = [];
  for (const rule of ORDER) {
    const r = close(rule, []);
    if (Array.isArray(r)) obligations.push(...r);
    else open.push(rule);
  }

  // Not true of every bank? Then perhaps of every bank like this one: describe the present case using
  // only the customer's own figures, prove the rest for that case, and drop the conditions not needed.
  let needs = open.length > 0 ? case_ : [];
  const prove = (ns: readonly Formula[]): Obligation[] | { rule: Solved; way: Formula } => {
    const all: Obligation[] = [];
    for (const rule of open) {
      const r = close(rule, ns);
      if (!Array.isArray(r)) return { rule, way: r };
      all.push(...r);
    }
    return all;
  };
  let proved = prove(needs);
  if (!Array.isArray(proved)) {
    const { rule, way } = proved;
    const witness = example([claim(needs, way), claim([], way)], one, helpers, facts, mine, env, rule);
    return { verdict: 'refused', sql: canonical, rule, ...(witness ? { witness } : {}), ms: ms() };
  }
  // A condition is dropped only if the proofs without it are in hand. Those are the ones that count.
  for (const n of [...needs]) {
    const fewer = needs.filter((x) => x !== n);
    const again = prove(fewer);
    if (Array.isArray(again)) [needs, proved] = [fewer, again];
  }
  obligations.push(...proved);
  return { verdict: 'allowed', sql: canonical, needs, obligations, ms: ms() };
}

export const ownEnv = (own: Own): Map<string, bigint> => new Map([...[...own.balances].map(([id, b]): [string, bigint] => [balance(id), b]), [SPENT, own.spentToday]]);

/** The case the customer is in now: which branches the program takes, and that balance and limit suffice. */
function present(program: readonly Statement[], mine: ReadonlySet<number>, facts: Facts, own: Own): Formula[] {
  const env = ownEnv(own);
  const known = (f: Formula) => f.op !== 'const' && [...variables(f)].every((x) => env.has(x));
  const o = run(program, facts, balance, 'n', (cond) => (known(cond) ? holds(cond, env) : undefined));
  const enough = [...o.steps.flatMap((s) => [...mine].map((i) => ge(s.get(i)!, num(0)))), ...broken(o, o, facts).limit.map(not)];
  const seen = new Set<string>();
  return [...enough, ...o.tests].filter((f) => known(f) && holds(f, env) && !seen.has(text(f)) && Boolean(seen.add(text(f))));
}

/** A few plain banks to try before the solver: most bad programs already fail on one of them. */
function examples(own: ReadonlyMap<string, bigint>, facts: Facts, mine: ReadonlySet<number>): Map<string, bigint>[] {
  const others = facts.accounts.filter((a) => !mine.has(a.id));
  const bank = (b: (i: number) => bigint, c: (i: number) => bigint) => new Map([...own, ...others.flatMap((a, i): [string, bigint][] => [[balance(a.id), b(i)], [`c${a.id}`, c(i)]])]);
  return [bank((i) => 4000n + 900n * BigInt(i), (i) => 7000n + 1100n * BigInt(i)), bank(() => 0n, () => 5001n), bank((i) => BigInt(i) * 60n, () => 0n)];
}

/** Works out every helper from the balances. */
function complete(bank: ReadonlyMap<string, bigint>, helpers: readonly Helper[]): Map<string, bigint> {
  const env = new Map(bank);
  for (const h of helpers) env.set(h.x, evaluate(holds(h.cond, env) ? h.then : h.other, env));
  return env;
}

function example(
  claims: readonly Formula[], o: Outcome, helpers: readonly Helper[], facts: Facts, mine: ReadonlySet<number>, own: ReadonlyMap<string, bigint>, rule: Solved,
): Witness | undefined {
  const today = [...own].map(([x, v]) => eq(variable(x), num(v)));
  const found = (f: Formula): Map<string, bigint> | undefined => {
    const quick = examples(own, facts, mine).map((e) => complete(e, helpers)).find((e) => holds(f, e));
    if (quick) return quick;
    const a = solve(f, { left: 300 });
    if (a.kind !== 'found') return undefined;
    const full = complete(a.point, helpers); // variables the formula never mentions may be anything: zero
    return holds(f, full) ? full : undefined;
  };
  for (const f of [and(...today, claims[0]!), ...claims]) {
    const env = found(f);
    if (!env) continue;
    const read = (m: ReadonlyMap<number, Lin>) => new Map([...m].map(([id, e]) => [id, evaluate(e, env)]));
    const w: Witness = {
      before: read(o.before), after: read(o.after), spentToday: env.get(SPENT) ?? 0n, today: today.every((t) => holds(t, env)),
    };
    if (rule === 'privacy') w.twin = new Map(facts.accounts.map(({ id }) => [id, env.get(mine.has(id) ? balance(id) : `c${id}`) ?? 0n]));
    const t = (col: string) => env.get(`t.${col}`);
    if (rule === 'privacy' && t('from_id') !== undefined) w.ledgerRow = { id: t('id') ?? 1n, from: t('from_id')!, to: t('to_id')!, amount: t('amount')! };
    return w;
  }
  return undefined;
}
