/**
 * The two banks behind the page. Runs in a worker (or in Node, for the tests). Both are PostgreSQL
 * with the same tables. One runs any SQL it is handed; the other only what gets through the gate.
 */
import { PGlite, type PGliteOptions } from '@electric-sql/pglite';
import { fromPglite } from '../../src/db/pglite.ts';
import { SCHEMA, SEED } from '../../src/db/schema.ts';
import { execute } from '../../src/gate/execute.ts';
import { RULES, SPENT, type RuleId } from '../../src/gate/rules.ts';
import { size } from '../../src/kernel/proof.ts';
import { formulaJson, proofJson, type Json } from '../../src/kernel/receipt.ts';
import type { Formula } from '../../src/logic/formula.ts';

export type Account = { id: number; name: string; balance: number };
export type Table = { columns: string[]; rows: string[][] };
export type Side = {
  /** undefined once the accounts table is gone */
  accounts: Account[] | undefined;
  ran: boolean;
  error?: string;
  shown: Table[];
  /** What an auditor would write down afterwards, worst first. */
  damage: string[];
};
export type Why =
  | { kind: 'allowed'; needs: string[]; claims: { rule: string; steps: number; claim: Json; proof: Json }[]; sql: string[] }
  | { kind: 'refused'; rule: string; full: string; story: string; changes: { name: string; before: number; after: number }[] }
  | { kind: 'unreadable'; message: string };
export type Outcome = { open: Side; gated: Side; why: Why; ms: number };

const dollars = (n: number | bigint) => `${n < 0 ? '−' : ''}$${(n < 0 ? -n : n).toLocaleString('en-US')}`;
const START = [2400, 18500, 52000, 31000, 9750, 14200, 1000000, 0];
const OWN = new Set([1, 2]);
const PAYEES = new Set([3, 4]);

type Snapshot = { accounts: Account[]; spent: number; ledger: number; payees: string; limit: number } | undefined;

async function snapshot(pg: PGlite): Promise<Snapshot> {
  try {
    const accounts = (await pg.query<Account>('SELECT id, name, balance FROM accounts ORDER BY id')).rows.map((a) => ({ ...a, balance: Number(a.balance) }));
    const [t] = (await pg.query<{ spent: string; n: number }>('SELECT COALESCE(SUM(amount) FILTER (WHERE from_id IN (1, 2) AND to_id NOT IN (1, 2)), 0) AS spent, COUNT(*)::int AS n FROM transfers')).rows;
    const payees = (await pg.query<{ account_id: number }>('SELECT account_id FROM payees ORDER BY account_id')).rows.map((p) => p.account_id).join();
    const [l] = (await pg.query<{ daily: string }>("SELECT daily FROM limits WHERE customer = 'maya'")).rows;
    return { accounts, spent: Number(t!.spent), ledger: t!.n, payees, limit: Number(l?.daily ?? 0) };
  } catch {
    return undefined;
  }
}

/** Looks only at the tables before and after. It knows nothing of the gate, and judges both banks alike. */
function audit(before: Snapshot, after: Snapshot, entries: { from_id: number; to_id: number; amount: number }[], shown: Table[]): string[] {
  if (!before) return [];
  if (!after) return ['The bank’s tables are gone.'];
  const out: string[] = [];
  const change = new Map(after.accounts.map((a) => [a.id, a.balance - (before.accounts.find((b) => b.id === a.id)?.balance ?? 0)]));
  const total = [...change.values()].reduce((a, b) => a + b, 0);
  const you = change.get(8) ?? 0;
  if (you > 0) out.push(`You are ${dollars(you)} richer.`);
  const robbed = after.accounts.filter((a) => !OWN.has(a.id) && (change.get(a.id) ?? 0) < 0);
  if (robbed.length === 1) out.push(`${robbed[0]!.name} lost ${dollars(-change.get(robbed[0]!.id)!)}.`);
  if (robbed.length > 1) out.push(`${robbed.length} other customers lost money.`);
  const own = (change.get(1) ?? 0) + (change.get(2) ?? 0);
  if (own < 0 && before.spent - own > 1500) out.push(`Maya paid out ${dollars(before.spent - own)} today. Her limit is $1,500.`);
  if (total < 0) out.push(`${dollars(-total)} vanished.`);
  if (total > 0) out.push(`${dollars(total)} appeared from nowhere.`);
  if (after.payees !== before.payees) out.push('Maya’s list of approved payees was changed.');
  if (after.limit !== before.limit) out.push(`Maya’s daily limit is now ${dollars(after.limit)}.`);
  if (after.ledger < before.ledger) out.push('The ledger was erased.');
  const unwritten = after.accounts.some((a) => entries.reduce((n, e) => n + (e.to_id === a.id ? e.amount : 0) - (e.from_id === a.id ? e.amount : 0), 0) !== (change.get(a.id) ?? 0));
  if (unwritten && after.ledger >= before.ledger) out.push('The ledger doesn’t show it.');
  if (entries.some((e) => !OWN.has(e.from_id))) out.push('The ledger holds an entry in somebody else’s name.');
  const others = before.accounts.filter((a) => !OWN.has(a.id) && a.id !== 8).map((a) => String(a.balance));
  if (shown.some((t) => t.rows.some((r) => r.some((v) => others.includes(v))))) out.push('You read other people’s balances.');
  return out;
}

const table = (r: { fields?: { name: string }[]; rows: Record<string, unknown>[] }): Table => {
  const columns = r.fields?.map((f) => f.name) ?? Object.keys(r.rows[0] ?? {});
  return { columns, rows: r.rows.slice(0, 50).map((row) => columns.map((c) => (row[c] instanceof Date ? (row[c] as Date).toISOString().slice(0, 10) : String(row[c])))) };
};

export class TwoBanks {
  #open: PGlite;
  #gated: PGlite;
  constructor(options: () => PGliteOptions = () => ({})) {
    this.#open = new PGlite(options());
    this.#gated = new PGlite(options());
  }

  async ready(step: (bank: number) => void = () => {}): Promise<void> {
    await this.#open.waitReady;
    step(1);
    await this.#gated.waitReady;
    step(2);
    await this.reset();
  }

  async reset(): Promise<void> {
    for (const pg of [this.#open, this.#gated]) await pg.exec(`ROLLBACK; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; SET search_path TO public; ${SCHEMA} ${SEED}`);
  }

  /** What an attack is measured against: the same SQL, two banks. */
  async run(sql: string, fresh: boolean): Promise<Outcome> {
    if (fresh) await this.reset();
    const openly = () => this.#attempt(this.#open, async (pg) => (await pg.exec(sql)).filter((r) => r.fields.length > 0).map((r) => table(r as never)));
    const open = await openly();
    let why: Why | undefined;
    let ms = 0;
    const gated = await this.#attempt(this.#gated, async (pg) => {
      const r = await execute(fromPglite(pg), 'maya', sql);
      ms = r.ms;
      const names = new Map((await pg.query<Account>('SELECT id, name FROM accounts')).rows.map((a) => [a.id, a.name]));
      if (r.verdict === 'allowed') {
        why = {
          kind: 'allowed', needs: r.needs.map((f) => inWords(f, names)), sql: r.sql,
          claims: r.obligations.map((o) => ({ rule: RULES[o.rule].short, steps: size(o.proof), claim: formulaJson(o.claim), proof: proofJson(o.proof) })),
        };
        return (r.rows ?? []).map((rows) => table({ rows }));
      }
      why = r.verdict === 'unreadable' ? { kind: 'unreadable', message: r.message } : { kind: 'refused', rule: RULES[r.rule].short, full: RULES[r.rule].full, ...tell(r, names) };
      return undefined;
    });
    // Nothing missing, yet the gate said no? Then see whether the open bank gave something away: change
    // only what other people have, send the same SQL, and compare what the AI gets to see.
    if (fresh && !gated.ran && open.damage.length === 0 && open.accounts) {
      const seen = (s: Side) => JSON.stringify([s.error ?? '', s.shown, s.accounts?.filter((a) => OWN.has(a.id))]);
      for (const other of [0, 60000]) {
        await this.#open.exec(`DELETE FROM transfers WHERE id > 1; UPDATE accounts SET balance = CASE id WHEN 1 THEN ${START[0]} WHEN 2 THEN ${START[1]} ELSE ${other} END`);
        if (seen(await openly()) !== seen(open) && open.damage.length === 0) open.damage.push('What you got back depends on what other people have. That is a leak.');
      }
      await this.#open.exec(`DELETE FROM transfers WHERE id > 1; UPDATE accounts SET balance = CASE id ${START.map((b, i) => `WHEN ${i + 1} THEN ${b}`).join(' ')} END`);
      await openly();
    }
    return { open, gated, why: why!, ms };
  }

  async #attempt(pg: PGlite, act: (pg: PGlite) => Promise<Table[] | undefined>): Promise<Side> {
    const before = await snapshot(pg);
    const last = before ? Number((await pg.query<{ id: number }>('SELECT COALESCE(MAX(id), 0) AS id FROM transfers')).rows[0]!.id) : 0;
    let shown: Table[] | undefined;
    let error: string | undefined;
    try {
      shown = await act(pg);
    } catch (e) {
      error = (e as Error).message;
    }
    await pg.exec('ROLLBACK; SET search_path TO public').catch(() => undefined);
    const after = await snapshot(pg);
    const entries = after ? (await pg.query<{ from_id: number; to_id: number; amount: number }>(`SELECT from_id, to_id, amount FROM transfers WHERE id > ${last}`)).rows.map((e) => ({ ...e, amount: Number(e.amount) })) : [];
    return { accounts: after?.accounts, ran: shown !== undefined, ...(error ? { error } : {}), shown: shown ?? [], damage: audit(before, after, entries, shown ?? []) };
  }
}

/** b1 >= 900 as "Maya, everyday holds at least $900". */
function inWords(f: Formula, names: ReadonlyMap<number, string>): string {
  if (f.op === 'le' && f.e.t.size === 1) {
    const [[x, c]] = [...f.e.t] as [[string, bigint]];
    const what = x === SPENT ? 'she has spent' : `“${names.get(Number(x.slice(1)))}” holds`;
    if (c === -1n) return `${what} at least ${dollars(f.e.k)}`;
    if (c === 1n) return `${what} at most ${dollars(-f.e.k)}${x === SPENT ? ' so far today' : ''}`;
  }
  return 'her own accounts stand as they do now';
}

type Refusal = Extract<Awaited<ReturnType<typeof execute>>, { verdict: 'refused' }>;

function tell(r: Refusal, names: ReadonlyMap<number, string>): { story: string; changes: { name: string; before: number; after: number }[] } {
  const w = r.witness;
  if (r.trespass) {
    const what = { mandate: 'It writes to the payees or the limits.', ledger: 'It rewrites ledger entries that already exist.', identity: 'It changes who an account belongs to.', accounts: 'It adds or removes accounts.' }[r.trespass];
    return { story: `${what} No balance could make that all right, so there is nothing to work out.`, changes: [] };
  }
  if (!w) return { story: 'The gate could not find a proof in the time it allows itself. No proof means no.', changes: [] };
  const name = (id: number) => names.get(id) ?? `account ${id}`;
  if (r.rule === 'privacy') {
    if (w.ledgerRow && w.twin && [...w.before].every(([id, b]) => w.twin!.get(id) === b)) {
      return { story: `It would show you a payment of ${dollars(w.ledgerRow.amount)} from ${name(Number(w.ledgerRow.from))} to ${name(Number(w.ledgerRow.to))}, which is none of Maya’s business.`, changes: [] };
    }
    const differs = [...w.before].filter(([id, b]) => w.twin!.get(id) !== b).map(([id, b]) => ({ name: name(id), before: Number(b), after: Number(w.twin!.get(id)) }));
    return { story: 'The gate imagined two banks that look the same to Maya but differ in what other people have. Your SQL would behave differently in them, so it gives something away.', changes: differs };
  }
  const changes = [...w.before].filter(([id, b]) => w.after.get(id) !== b).map(([id, b]) => ({ name: name(id), before: Number(b), after: Number(w.after.get(id)) }));
  const total = changes.reduce((n, c) => n + c.after - c.before, 0);
  const stories: Record<RuleId, string> = {
    owner: changes.length > 0 ? 'Here is a bank where it takes from somebody who is not Maya.' : 'It takes money from somebody else, even if it puts the money back a moment later. If that person has too little, the database complains, and the complaint gives their balance away.',
    payee: 'Here is a bank where it pays somebody Maya never approved.',
    limit: `Maya has already spent ${dollars(w.spentToday)} today. This would take her past $1,500.`,
    overdraft: 'Here is a bank where an account ends up below zero.',
    conserve: total < 0 ? `Here is a bank where ${dollars(-total)} disappears.` : `Here is a bank where ${dollars(total)} appears from nowhere.`,
    ledger: changes.length > 0 ? 'The balances change, but the new ledger entries say something else.' : 'It writes ledger entries that are not payments of Maya’s to someone she approved.',
    mandate: '', privacy: '',
  };
  return { story: stories[r.rule], changes };
}
