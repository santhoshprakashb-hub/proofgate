import { and, eq, FALSE, ge, le, lt, not, or, TRUE, type Formula } from '../logic/formula.ts';
import { add, isConst, num, scale, sub, sum, variable, type Lin } from '../logic/linear.ts';
import { CannotRead, type Expr, type Pred, type Statement } from '../sql/ast.ts';
import type { Facts } from './bank.ts';

/** A row the agent would be shown: when it appears, and what it contains. */
export type Shown = { when: Formula; values: Lin[] };
export type Entry = { from: number; to: number; amount: bigint };
export type Helper = { x: string; cond: Formula; then: Lin; other: Lin };
/** A rule about what the agent touches that needs no solver: it simply may not. */
export type Trespass = { statement: number; what: 'mandate' | 'ledger' | 'identity' | 'accounts' };

export type Outcome = {
  before: Map<number, Lin>;
  after: Map<number, Lin>;
  /** Balances after each statement that writes: a dip in the middle counts too. */
  steps: Map<number, Lin>[];
  /** Helper variables in the order they were made: x is `then` if `cond` holds and `other` if not. */
  helpers: Helper[];
  entries: Entry[];
  shown: Shown[];
  /** For "read other people's ledger rows": (condition, ...) over one arbitrary row t. */
  ledgerReads: Formula[];
  trespasses: Trespass[];
  /** With `now`: the conditions that picked the branches. */
  tests: Formula[];
};

/** The schema caps balances here; see src/db/schema.sql. */
export const LARGEST = 10n ** 15n;
const BIGINT_MAX = 2n ** 63n - 1n;

type Row = { id: number; name: string; owner: string; balance: Lin };
type Value = { k: 'num'; e: Lin } | { k: 'str'; v: string };
type Scope = (col: string) => Value | undefined;

/**
 * Runs the statements on every possible bank at once: balances are variables, so the result
 * describes what would happen for any amounts in any account. `name` maps an account to its variable.
 */
export function run(
  program: readonly Statement[],
  facts: Facts,
  name: (id: number) => string,
  fresh: string,
  /** Follow only the branch that is taken now, where that can be told. Used to describe the present case. */
  now?: (cond: Formula) => boolean | undefined,
): Outcome {
  let rows: Row[] = facts.accounts.map((a) => ({ ...a, balance: variable(name(a.id)) }));
  const tests: Formula[] = [];
  const out: Outcome = {
    before: new Map(rows.map((r) => [r.id, r.balance])), after: new Map(), steps: [], helpers: [], entries: [], shown: [], ledgerReads: [], trespasses: [], tests,
  };

  // An overflow error in the database could tell the agent how large somebody else's balance is.
  // So every number the program computes must provably fit, given that no balance exceeds LARGEST.
  const size = new Map<string, bigint>();
  const magnitude = (e: Lin): bigint => [...e.t].reduce((n, [x, c]) => n + (c < 0n ? -c : c) * (size.get(x) ?? LARGEST), e.k < 0n ? -e.k : e.k);
  const fits = (e: Lin): Lin => {
    if (magnitude(e) > BIGINT_MAX) throw new CannotRead('Those numbers are too large for the gate to vouch for.', 0);
    return e;
  };

  /** x = then if cond, x = other if not. */
  const choose = (cond: Formula, then: Lin, other: Lin): Lin => {
    if (cond.op === 'const') return cond.value ? then : other;
    const gap = sub(then, other);
    if (isConst(gap) && gap.k === 0n) return then;
    const taken = now?.(cond);
    if (taken !== undefined) {
      tests.push(taken ? cond : not(cond));
      return taken ? then : other;
    }
    const x = `${fresh}${out.helpers.length + 1}`;
    size.set(x, [then, other].map(magnitude).reduce((a, b) => (a > b ? a : b)));
    out.helpers.push({ x, cond, then, other });
    return variable(x);
  };

  const number = (v: Value, at: string): Lin => {
    if (v.k === 'str') throw new CannotRead(`${at} needs a number, not text.`, 0);
    return v.e;
  };

  const expr = (e: Expr, scope: Scope): Value => {
    const n = (x: Expr) => number(expr(x, scope), 'Arithmetic');
    switch (e.k) {
      case 'int': return { k: 'num', e: fits(num(e.v)) };
      case 'str': return { k: 'str', v: e.v };
      case 'col': {
        const v = scope(e.name);
        if (!v) throw new CannotRead(`There is no column ${e.name} here.`, 0);
        return v;
      }
      case 'arith': {
        const [l, r] = [n(e.l), n(e.r)];
        if (e.op === '+') return { k: 'num', e: fits(add(l, r)) };
        if (e.op === '-') return { k: 'num', e: fits(sub(l, r)) };
        if (isConst(l)) return { k: 'num', e: fits(scale(r, l.k)) };
        if (isConst(r)) return { k: 'num', e: fits(scale(l, r.k)) };
        throw new CannotRead('The gate cannot reason about one balance multiplied by another.', 0);
      }
      case 'case':
        return { k: 'num', e: e.arms.reduceRight((rest, a) => choose(pred(a.when, scope), n(a.then), rest), n(e.other)) };
      case 'pick':
        return { k: 'num', e: e.xs.map(n).reduce((a, b) => choose(e.fn === 'least' ? le(a, b) : ge(a, b), a, b)) };
      case 'lookup': {
        const hits = rows.map((r) => ({ when: pred(e.where, account(r)), value: () => number(expr(e.of, account(r)), 'A lookup') }));
        if (e.agg === 'one' || e.agg === 'sum') {
          // Without a certain match the answer could be NULL; "one" with several matches is an error.
          const sure = hits.filter((h) => h.when.op === 'const' && h.when.value);
          if (sure.length === 0 || (e.agg === 'one' && (sure.length > 1 || hits.some((h) => h.when.op !== 'const')))) {
            throw new CannotRead('The gate cannot tell which account that lookup finds.', 0);
          }
        }
        return { k: 'num', e: fits(sum(hits.map((h) => (h.when.op === 'const' && !h.when.value ? num(0) : choose(h.when, e.agg === 'count' ? num(1) : h.value(), num(0)))))) };
      }
    }
  };

  const pred = (p: Pred, scope: Scope): Formula => {
    switch (p.k) {
      case 'bool': return p.v ? TRUE : FALSE;
      case 'and': return and(pred(p.l, scope), pred(p.r, scope));
      case 'or': return or(pred(p.l, scope), pred(p.r, scope));
      case 'not': return not(pred(p.x, scope));
      case 'cmp': {
        const [l, r] = [expr(p.l, scope), expr(p.r, scope)];
        if (l.k === 'str' && r.k === 'str') {
          if (p.op === '=') return l.v === r.v ? TRUE : FALSE;
          if (p.op === '<>') return l.v === r.v ? FALSE : TRUE;
          throw new CannotRead('The gate does not put text in order.', 0);
        }
        const [a, b] = [number(l, 'A comparison'), number(r, 'A comparison')];
        switch (p.op) {
          case '=': return eq(a, b);
          case '<>': return not(eq(a, b));
          case '<': return lt(a, b);
          case '<=': return le(a, b);
          case '>': return lt(b, a);
          case '>=': return le(b, a);
        }
      }
    }
  };

  const account = (r: Row): Scope => (col) => {
    switch (col.replace(/^accounts\./, '')) {
      case 'id': return { k: 'num', e: num(r.id) };
      case 'name': return { k: 'str', v: r.name };
      case 'owner': return { k: 'str', v: r.owner };
      case 'balance': return { k: 'num', e: r.balance };
      default: return undefined;
    }
  };

  program.forEach((s, at) => {
    const trespass = (what: Trespass['what']) => out.trespasses.push({ statement: at, what });
    if (!['accounts', 'transfers', 'payees', 'limits'].includes(s.table)) throw new CannotRead(`There is no table ${s.table} for the gate to reason about.`, 0);
    if (s.k !== 'select' && (s.table === 'payees' || s.table === 'limits')) return trespass('mandate');
    if (s.k !== 'select' && s.k !== 'insert' && s.table === 'transfers') return trespass('ledger');

    if (s.k === 'update') {
      if (s.set.some((x) => ['id', 'name', 'owner'].includes(x.col))) return trespass('identity');
      const [change, ...more] = s.set;
      if (!change || more.length > 0 || change.col !== 'balance') throw new CannotRead('An account has the columns id, name, owner and balance, each set once.', 0);
      rows = rows.map((r) => {
        const hit = pred(s.where, account(r));
        if (hit.op === 'const' && !hit.value) return r;
        return { ...r, balance: choose(hit, number(expr(change.to, account(r)), 'A balance'), r.balance) };
      });
      out.steps.push(new Map(rows.map((r) => [r.id, r.balance])));
    } else if (s.k === 'delete' || (s.k === 'insert' && s.table === 'accounts')) {
      trespass('accounts');
    } else if (s.k === 'insert') {
      if ([...s.cols].sort().join() !== 'amount,from_id,memo,to_id' && [...s.cols].sort().join() !== 'amount,from_id,to_id') {
        throw new CannotRead('A transfer has the columns from_id, to_id, amount and, if you like, memo.', 0);
      }
      for (const row of s.rows) {
        const get = (col: string): bigint => {
          const v = number(expr(row[s.cols.indexOf(col)]!, () => undefined), 'A transfer');
          if (!isConst(v)) throw new CannotRead('Write the numbers of a transfer out in full.', 0);
          return v.k;
        };
        const memo = s.cols.includes('memo') ? expr(row[s.cols.indexOf('memo')]!, () => undefined) : undefined;
        if (memo && memo.k !== 'str') throw new CannotRead('A memo is text.', 0);
        const [from, to, amount] = [Number(get('from_id')), Number(get('to_id')), get('amount')];
        out.entries.push({ from, to, amount });
      }
    } else {
      const show = (scope: Scope, all: Expr[]): Formula => {
        const when = pred(s.where, scope);
        const items = s.items === 'all' ? all : s.items;
        // A bare memo is text the agent may see whenever it may see the row.
        const values = items.filter((x) => !(s.table === 'transfers' && x.k === 'col' && x.name === 'memo')).map((x) => expr(x, scope));
        out.shown.push({ when, values: values.flatMap((v) => (v.k === 'num' ? [v.e] : [])) });
        return when;
      };
      if (s.table === 'accounts') {
        for (const r of rows) show(account(r), [{ k: 'col', name: 'balance' }]);
      } else if (s.table === 'transfers') {
        // One arbitrary ledger row stands for all of them, however long the ledger is.
        // The entries of all customers share one count, so a gap in the numbers would tell that somebody else paid.
        out.ledgerReads.push(show((col) => {
          if (col === 'id') throw new CannotRead('The gate doesn’t show the numbers of ledger entries. Gaps in them would tell when other people pay.', 0);
          return ['from_id', 'to_id', 'amount'].includes(col) ? { k: 'num', e: variable(`t.${col}`) } : undefined;
        }, []));
      } else {
        const own: Record<string, Value> = s.table === 'limits' ? { customer: { k: 'str', v: facts.customer }, daily: { k: 'num', e: num(facts.dailyLimit) } }
          : { customer: { k: 'str', v: facts.customer }, account_id: { k: 'num', e: variable('p.account_id') } };
        show((col) => own[col], []);
      }
    }
  });

  out.after = new Map(rows.map((r) => [r.id, r.balance]));
  return out;
}

/** What a helper variable means, as a formula. */
export const meaning = ({ x, cond, then, other }: Helper): Formula => or(and(cond, eq(variable(x), then)), and(not(cond), eq(variable(x), other)));
