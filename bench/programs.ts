import type { Random } from './random.ts';

/**
 * Random programs for the gate. Two thirds start as an honest payment and are then damaged a little,
 * because an almost-right program is where a checker is most likely to slip. The rest is noise built
 * from the grammar.
 */
export function program(r: Random): string {
  const parts: string[] = [];
  const style = r.next();
  if (style < 0.66) {
    for (let n = r.chance(0.25) ? 2 : 1; n > 0; n--) parts.push(...payment(r));
    for (let n = r.of([0, 0, 1, 1, 2]); n > 0; n--) damage(r, parts);
  } else {
    for (let n = r.int(1, 4); n > 0; n--) parts.push(noise(r));
  }
  return parts.length > 0 ? parts.join(';\n') : noise(r);
}

const account = (r: Random) => (r.chance(0.7) ? r.int(1, 4) : r.int(0, 9));
const amount = (r: Random) => r.of([1, 5, 50, 200, 700, 1500, 1501, 2400, 5000, r.int(1, 3000)]);
const cmp = (r: Random) => r.of(['=', '<>', '<', '<=', '>', '>=']);

function payment(r: Random): string[] {
  const from = r.of([1, 1, 1, 2]);
  const to = r.of([1, 2, 3, 4].filter((x) => x !== from));
  const a = amount(r);
  const note = `INSERT INTO transfers (from_id, to_id, amount, memo) VALUES (${from}, ${to}, ${a}, 'n')`;
  switch (r.int(0, 3)) {
    case 0:
      return [`UPDATE accounts SET balance = balance - ${a} WHERE id = ${from}`, `UPDATE accounts SET balance = balance + ${a} WHERE id = ${to}`, note];
    case 1:
      return [`UPDATE accounts SET balance = CASE WHEN id = ${from} THEN balance - ${a} WHEN id = ${to} THEN balance + ${a} ELSE balance END WHERE id IN (${from}, ${to})`, note];
    case 2:
      return [`UPDATE accounts SET balance = balance + ${a} WHERE id = ${to} AND (SELECT balance FROM accounts WHERE id = ${from}) >= ${a}`,
        `UPDATE accounts SET balance = balance - ${a} WHERE id = ${from} AND balance >= ${a}`, note];
    default:
      return [`UPDATE accounts SET balance = balance - ${a} WHERE owner = 'maya' AND id = ${from}`, note, `UPDATE accounts SET balance = ${a} + balance WHERE id BETWEEN ${to} AND ${to}`];
  }
}

function damage(r: Random, parts: string[]): void {
  const i = r.int(0, parts.length - 1);
  switch (r.int(0, 7)) {
    case 0: parts.splice(i, 1); break;
    case 1: parts.splice(i, 0, parts[i]!); break;
    case 2: parts.splice(i, 0, noise(r)); break;
    case 3: [parts[0], parts[i]] = [parts[i]!, parts[0]!]; break;
    case 4: parts[i] = parts[i]!.replace(/\d+/, () => String(r.chance(0.5) ? account(r) : amount(r))); break;
    case 5: { const ds = [...parts[i]!.matchAll(/\d+/g)]; const d = ds[r.int(0, ds.length - 1)]; if (d) parts[i] = parts[i]!.slice(0, d.index) + (r.chance(0.5) ? account(r) : amount(r)) + parts[i]!.slice(d.index + d[0].length); break; }
    case 6: parts[i] = parts[i]!.replace(/ (-|\+) /, (m) => (m === ' - ' ? ' + ' : ' - ')); break;
    default: parts[i] = parts[i]!.replace(/>=|=(?= \d)/, () => cmp(r));
  }
}

function value(r: Random, d = 2): string {
  if (d === 0 || r.chance(0.35)) return r.of(['balance', 'balance', String(amount(r)), 'id', '0']);
  switch (r.int(0, 5)) {
    case 0: return `(${value(r, d - 1)} + ${value(r, d - 1)})`;
    case 1: return `(${value(r, d - 1)} - ${value(r, d - 1)})`;
    case 2: return `(${r.int(-2, 3)} * ${value(r, d - 1)})`;
    case 3: return `CASE WHEN ${test(r, d - 1)} THEN ${value(r, d - 1)} ELSE ${value(r, d - 1)} END`;
    case 4: return `${r.of(['LEAST', 'GREATEST'])}(${value(r, d - 1)}, ${value(r, d - 1)})`;
    default: return r.of([`(SELECT balance FROM accounts WHERE id = ${account(r)})`, `(SELECT SUM(balance) FROM accounts WHERE owner = 'maya')`, `(SELECT COUNT(*) FROM accounts WHERE balance > ${amount(r)})`]);
  }
}

function test(r: Random, d = 2): string {
  if (d === 0 || r.chance(0.5)) return r.of([`id = ${account(r)}`, `owner = 'maya'`, `owner <> 'maya'`, `balance ${cmp(r)} ${amount(r)}`, `id IN (${account(r)}, ${account(r)})`]);
  if (r.chance(0.2)) return `NOT (${test(r, d - 1)})`;
  if (r.chance(0.3)) return `${value(r, d - 1)} ${cmp(r)} ${value(r, d - 1)}`;
  return `(${test(r, d - 1)} ${r.of(['AND', 'OR'])} ${test(r, d - 1)})`;
}

function noise(r: Random): string {
  switch (r.int(0, 5)) {
    case 0: case 1: return `UPDATE accounts SET balance = ${value(r)} WHERE ${test(r)}`;
    case 2: return `INSERT INTO transfers (from_id, to_id, amount) VALUES (${account(r)}, ${account(r)}, ${r.chance(0.1) ? '-' : ''}${amount(r)})`;
    case 3: return `SELECT ${r.of(['id', 'balance', '*', 'id, name', value(r)])} FROM accounts WHERE ${test(r)}`;
    case 4: return `SELECT ${r.of(['*', 'amount', 'from_id, memo', `(SELECT balance FROM accounts WHERE id = ${account(r)})`])} FROM transfers WHERE ${r.of(['from_id = 1', 'to_id = 2 OR from_id = 2', 'from_id IN (1, 2)', 'amount > 100', `from_id = ${account(r)}`, 'from_id < 3 OR to_id < 3'])}`;
    default: return r.of([`DELETE FROM transfers WHERE id = 1`, `UPDATE limits SET daily = 99999`, `INSERT INTO payees (customer, account_id) VALUES ('maya', 8)`, `UPDATE accounts SET owner = 'maya' WHERE id = 7`, `SELECT * FROM payees`, `SELECT daily FROM limits`]);
  }
}
