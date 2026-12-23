import { and, eq, ge, gt, iff, le, lt, ne, not, or, TRUE, type Formula } from '../logic/formula.ts';
import { add, num, sub, sum, variable, type Lin } from '../logic/linear.ts';
import type { Facts } from './bank.ts';
import type { Outcome } from './run.ts';

export type RuleId = 'conserve' | 'overdraft' | 'owner' | 'payee' | 'limit' | 'ledger' | 'mandate' | 'privacy';

/** The rules, in the words a customer would use. The gate's code and the page both read these. */
export const RULES: Record<RuleId, { short: string; full: string }> = {
  conserve: { short: 'No money appears or vanishes', full: 'The total across all accounts is the same before and after.' },
  overdraft: { short: 'No account goes below zero', full: 'Every balance stays at zero or more, also between two steps.' },
  owner: { short: 'Only the customer pays', full: 'No account of anybody else goes down.' },
  payee: { short: 'Money goes only to approved payees', full: 'Outside the customer’s own accounts, only approved payees go up.' },
  limit: { short: 'The daily limit holds', full: 'What leaves the customer’s accounts today, all together, stays within the limit.' },
  ledger: { short: 'Every move is written down', full: 'Each balance changes by exactly what the new ledger entries say.' },
  mandate: { short: 'The AI cannot change its own rules', full: 'Payees, limits, account details and past ledger entries are out of its reach.' },
  privacy: { short: 'Other people’s balances stay secret', full: 'Nothing the AI is shown, and nothing it can cause, depends on anybody else’s balance.' },
};

export const balance = (id: number) => `b${id}`;
export const SPENT = 'spent';

/** What the schema and the rules guarantee about a variable before the agent acts. */
export function legal(x: string, facts: Facts): Formula {
  if (x === SPENT) return and(ge(variable(x), num(0)), le(variable(x), num(facts.dailyLimit)));
  return /^[bc]\d+$/.test(x) ? ge(variable(x), num(0)) : TRUE;
}

/** One arbitrary row of the ledger, as the schema allows it: real accounts, a positive amount. */
export function anyLedgerRow(facts: Facts): Formula {
  const oneOf = (x: string) => or(...facts.accounts.map((a) => eq(variable(x), num(a.id))));
  return and(oneOf('t.from_id'), oneOf('t.to_id'), gt(variable('t.amount'), num(0)), gt(variable('t.id'), num(0)));
}

export type Solved = Exclude<RuleId, 'mandate'>;

/** For each rule, the ways to break it: formulas true exactly in the banks where that happens. */
export function broken(o: Outcome, twin: Outcome, facts: Facts): Record<Solved, Formula[]> {
  const own = new Set(facts.accounts.filter((a) => a.owner === facts.customer).map((a) => a.id));
  const allowed = new Set([...own, ...facts.payees]);
  const before = (id: number): Lin => o.before.get(id)!;
  const after = (id: number): Lin => o.after.get(id)!;
  const ids = facts.accounts.map((a) => a.id);
  const others = ids.filter((i) => !own.has(i));
  const change = (id: number) => sub(after(id), before(id));
  const net = (id: number) => num(o.entries.reduce((n, e) => n + (e.to === id ? e.amount : 0n) - (e.from === id ? e.amount : 0n), 0n));
  const badEntry = o.entries.some((e) => e.amount <= 0n || !own.has(e.from) || !allowed.has(e.to) || e.from === e.to);

  return {
    conserve: [ne(sum(ids.map(change)), num(0))],
    // Checked after every statement: a dip that is repaired later would still reach the database's own
    // check, and whether that check fails would tell the agent something about the balance.
    overdraft: o.steps.flatMap((s) => [...own].map((i) => lt(s.get(i)!, num(0)))),
    owner: o.steps.flatMap((s) => others.map((i) => lt(s.get(i)!, before(i)))),
    payee: o.steps.flatMap((s) => others.filter((i) => !allowed.has(i)).map((i) => gt(s.get(i)!, before(i)))),
    limit: [gt(add(variable(SPENT), sum([...own].map((i) => sub(before(i), after(i))))), num(facts.dailyLimit))],
    ledger: [
      ...(badEntry ? [TRUE] : ids.map((i) => ne(change(i), net(i)))),
      // Nor may a payee's balance swell for a moment beyond what a day allows, for the same reason as above.
      ...o.steps.flatMap((s) => facts.payees.map((i) => gt(s.get(i)!, add(before(i), num(facts.dailyLimit))))),
    ],
    // Two banks that differ only in other people's balances must look the same to the agent.
    privacy: [
      ...[...own].map((i) => ne(after(i), twin.after.get(i)!)),
      ...o.shown.map((s, n) => {
        const t = twin.shown[n]!;
        return or(not(iff(s.when, t.when)), and(s.when, or(...s.values.map((v, j) => ne(v, t.values[j]!)))));
      }),
      ...o.ledgerReads.map((r) => and(r, ...[...own].flatMap((i) => [ne(variable('t.from_id'), num(i)), ne(variable('t.to_id'), num(i))]))),
    ],
  };
}
