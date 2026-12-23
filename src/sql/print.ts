import type { Expr, Pred, Statement } from './ast.ts';

/**
 * Writes SQL back out from the parsed form. The database only ever runs this text, never the text
 * the agent sent, so a trick that Postgres and our parser would read differently has nothing to hide in.
 */
export function print(s: Statement): string {
  switch (s.k) {
    case 'update': return `UPDATE ${s.table} SET ${s.set.map((x) => `${x.col} = ${expr(x.to)}`).join(', ')}${where(s.where)}`;
    case 'insert': return `INSERT INTO ${s.table} (${s.cols.join(', ')}) VALUES ${s.rows.map((r) => `(${r.map(expr).join(', ')})`).join(', ')}`;
    case 'delete': return `DELETE FROM ${s.table}${where(s.where)}`;
    case 'select': return `SELECT ${s.items === 'all' ? EVERYTHING[s.table] ?? '*' : s.items.map(expr).join(', ')} FROM ${s.table}${where(s.where)} ORDER BY ${ORDER[s.table] ?? '1'}`;
  }
}

/** Rows always come in a fixed order: the order on disk would show which rows changed lately. */
const ORDER: Record<string, string> = { accounts: 'id', transfers: 'id', payees: 'account_id', limits: 'customer' };

/** `*` on the ledger leaves out the entry numbers, which are not for the agent to see. */
const EVERYTHING: Record<string, string> = { transfers: 'from_id, to_id, amount, memo, made_on' };

const where = (p: Pred) => (p.k === 'bool' && p.v ? '' : ` WHERE ${pred(p)}`);

function expr(e: Expr): string {
  switch (e.k) {
    case 'int': return String(e.v);
    case 'str': return `'${e.v.replaceAll("'", "''")}'`;
    case 'col': return e.name;
    case 'arith':
      if (e.op === '-' && e.l.k === 'int' && e.l.v === 0n && e.r.k === 'int') return `(-${e.r.v})`;
      // Two small integers would be computed in 32 bits and could overflow where the proof saw no trouble.
      return `(${expr(e.l)}${wide(e.l) || wide(e.r) ? '' : '::bigint'} ${e.op} ${expr(e.r)})`;
    case 'case': return `CASE ${e.arms.map((a) => `WHEN ${pred(a.when)} THEN ${expr(a.then)}`).join(' ')} ELSE ${expr(e.other)} END`;
    case 'pick': return `${e.fn.toUpperCase()}(${e.xs.map(expr).join(', ')})`;
    case 'lookup': return `(SELECT ${e.agg === 'one' ? expr(e.of) : e.agg === 'sum' ? `SUM(${expr(e.of)})` : 'COUNT(*)'} FROM accounts${where(e.where)})`;
  }
}

function pred(p: Pred): string {
  switch (p.k) {
    case 'bool': return p.v ? 'TRUE' : 'FALSE';
    case 'cmp': return `${expr(p.l)} ${p.op} ${expr(p.r)}`;
    case 'and': case 'or': return `(${pred(p.l)} ${p.k.toUpperCase()} ${pred(p.r)})`;
    case 'not': return `NOT (${pred(p.x)})`;
  }
}

/** Does PostgreSQL already compute this in 64 bits or more? */
function wide(e: Expr): boolean {
  switch (e.k) {
    case 'int': return e.v > 2147483647n;
    case 'str': return false;
    case 'col': return e.name.endsWith('balance') || e.name === 'amount' || e.name === 'daily';
    case 'arith': return e.op !== '-' || !(e.l.k === 'int' && e.l.v === 0n && e.r.k === 'int');
    case 'case': return [...e.arms.map((a) => a.then), e.other].some(wide);
    case 'pick': return e.xs.some(wide);
    case 'lookup': return e.agg !== 'one' || wide(e.of);
  }
}
