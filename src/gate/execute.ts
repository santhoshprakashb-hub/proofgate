import { Retry, type Database, type Row, type Session } from '../db/database.ts';
import { holds } from '../logic/formula.ts';
import type { Facts, Own } from './bank.ts';
import { decide, ownEnv, type Decision } from './gate.ts';

export type Result = Decision & { ran: boolean; rows?: Row[][] };

/** Reads the facts and the customer's own figures. `lock` holds the customer's accounts until commit. */
export async function look(db: Session, customer: string, lock = false): Promise<{ facts: Facts; own: Own }> {
  const mine = await db.query(`SELECT id, balance FROM accounts WHERE owner = $1 ORDER BY id${lock ? ' FOR UPDATE' : ''}`, [customer]);
  const accounts = await db.query('SELECT id, name, owner FROM accounts ORDER BY id');
  const payees = await db.query('SELECT account_id FROM payees WHERE customer = $1 ORDER BY account_id', [customer]);
  const limit = await db.query('SELECT daily FROM limits WHERE customer = $1', [customer]);
  const spent = await db.query(
    `SELECT COALESCE(SUM(t.amount), 0) AS spent FROM transfers t JOIN accounts f ON f.id = t.from_id JOIN accounts o ON o.id = t.to_id
     WHERE f.owner = $1 AND o.owner <> $1 AND t.made_on = CURRENT_DATE`, [customer]);
  return {
    facts: {
      customer,
      accounts: accounts.map((a) => ({ id: Number(a.id), name: String(a.name), owner: String(a.owner) })),
      payees: payees.map((p) => Number(p.account_id)),
      dailyLimit: BigInt(String(limit[0]?.daily ?? 0)),
    },
    own: { balances: new Map(mine.map((a) => [Number(a.id), BigInt(String(a.balance))])), spentToday: BigInt(String(spent[0]!.spent)) },
  };
}

const fingerprint = (f: Facts) => JSON.stringify(f, (_, v) => (typeof v === 'bigint' ? String(v) : v));

/**
 * The only way in for an agent. Proves first, with no lock held; then, in one transaction, locks the
 * customer's accounts, checks that the facts and the proof's conditions still hold, and runs the SQL
 * that was proved. If the bank moved meanwhile, it starts again. The proof covers every balance of
 * everybody else, so their accounts need no lock and no second look.
 */
export async function execute(db: Database, customer: string, sql: string, attempts = 8): Promise<Result> {
  for (let n = 0; n < attempts; n++) {
    const seen = await look(db, customer);
    const decision = decide(sql, seen.facts, seen.own);
    if (decision.verdict !== 'allowed') return { ...decision, ran: false };
    try {
      const rows = await db.transaction(async (tx) => {
        const now = await look(tx, customer, true);
        const same = fingerprint(now.facts) === fingerprint(seen.facts);
        if (!same || !decision.needs.every((f) => holds(f, ownEnv(now.own)))) return undefined;
        const out: Row[][] = [];
        for (const s of decision.sql) {
          const r = await tx.query(s);
          if (s.startsWith('SELECT')) out.push(r);
        }
        return out;
      });
      if (rows) return { ...decision, ran: true, rows };
    } catch (e) {
      if (!(e instanceof Retry)) throw e;
    }
  }
  throw new Error('The bank is too busy: the customer’s accounts kept changing.');
}
