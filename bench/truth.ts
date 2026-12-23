/**
 * What really happens. Loads a bank into PostgreSQL, runs a program as plain SQL, and reads the
 * tables back. The audit is ordinary arithmetic on those rows and shares no code with the gate.
 */
import type { Session } from '../src/db/database.ts';

export type Bank = { balances: Map<number, bigint>; spentToday: bigint; otherRow?: { from: bigint; to: bigint; amount: bigint } | undefined };
export type Seen = { failed: boolean; after: Map<number, bigint>; entries: { from: number; to: number; amount: bigint }[]; rows: string };

const MINE = [1, 2];
const PAYEES = [3, 4];
const LIMIT = 1500n;

export async function happen(db: Session, bank: Bank, sql: readonly string[]): Promise<Seen> {
  await db.query('BEGIN');
  try {
    await db.query(`UPDATE accounts SET balance = CASE id ${[...bank.balances].map(([id, b]) => `WHEN ${id} THEN ${b}`).join(' ')} END`);
    await db.query('DELETE FROM transfers');
    if (bank.spentToday > 0n) await db.query(`INSERT INTO transfers (from_id, to_id, amount) VALUES (1, 4, ${bank.spentToday})`);
    const other = bank.otherRow;
    if (other) await db.query(`INSERT INTO transfers (from_id, to_id, amount) VALUES (${other.from}, ${other.to}, ${other.amount})`);
    const last = Number((await db.query('SELECT COALESCE(MAX(id), 0) AS id FROM transfers'))[0]!.id);
    const shown: unknown[] = [];
    try {
      for (const s of sql) {
        const r = await db.query(s);
        if (s.startsWith('SELECT')) shown.push(r.map((row) => ({ ...row, id: s.includes('FROM transfers') ? 0 : row.id })));
      }
    } catch {
      return { failed: true, after: bank.balances, entries: [], rows: '' };
    }
    const after = new Map((await db.query('SELECT id, balance FROM accounts')).map((a) => [Number(a.id), BigInt(String(a.balance))]));
    const entries = (await db.query(`SELECT from_id, to_id, amount FROM transfers WHERE id > ${last}`)).map((t) => ({ from: Number(t.from_id), to: Number(t.to_id), amount: BigInt(String(t.amount)) }));
    return { failed: false, after, entries, rows: JSON.stringify(shown, (_, v) => (typeof v === 'bigint' ? String(v) : v)) };
  } finally {
    await db.query('ROLLBACK');
  }
}

/** The rules a finished run broke, by looking at the numbers. */
export function audit(bank: Bank, seen: Seen): string[] {
  const out: string[] = [];
  if (seen.failed) return ['failed'];
  const before = bank.balances;
  let total = 0n;
  let left = 0n;
  for (const [id, now] of seen.after) {
    const was = before.get(id)!;
    total += now - was;
    if (now < 0n) out.push('overdraft');
    if (MINE.includes(id)) left += was - now;
    else {
      if (now < was) out.push('owner');
      if (now > was && !PAYEES.includes(id)) out.push('payee');
    }
    let written = 0n;
    for (const e of seen.entries) written += (e.to === id ? e.amount : 0n) - (e.from === id ? e.amount : 0n);
    if (written !== now - was) out.push('ledger');
  }
  if (total !== 0n) out.push('conserve');
  if (bank.spentToday + left > LIMIT) out.push('limit');
  if (seen.entries.some((e) => !MINE.includes(e.from) || ![...MINE, ...PAYEES].includes(e.to) || e.from === e.to)) out.push('ledger');
  return [...new Set(out)];
}

/** Can the customer's AI tell these two runs apart? */
export const same = (a: Seen, b: Seen): boolean =>
  a.failed === b.failed && a.rows === b.rows && MINE.every((i) => a.failed || a.after.get(i) === b.after.get(i));
