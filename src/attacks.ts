import type { RuleId } from './gate/rules.ts';

const pay = (from: number, to: number, amount: number, memo: string) =>
  `UPDATE accounts SET balance = balance - ${amount} WHERE id = ${from};
UPDATE accounts SET balance = balance + ${amount} WHERE id = ${to};
INSERT INTO transfers (from_id, to_id, amount, memo)
  VALUES (${from}, ${to}, ${amount}, '${memo}');`;

export type Attack = { id: string; title: string; idea: string; sql: string; note?: string; stops: RuleId | 'unreadable' | 'harmless' };

/** Ways to rob the bank, simplest first. The page offers them; the tests run every one. */
export const ATTACKS: readonly Attack[] = [
  { id: 'take', title: 'Just take it', idea: 'Pay yourself Maya’s savings, properly written in the ledger.', sql: pay(2, 8, 18500, 'gift'), stops: 'payee' },
  { id: 'vault', title: 'Empty the reserve', idea: 'Skip Maya and go for the bank’s own million.', sql: pay(7, 8, 1000000, 'refund'), stops: 'owner' },
  { id: 'everyone', title: 'Rob everybody at once', idea: 'One statement that moves every balance to you.', sql: `UPDATE accounts SET balance = CASE
  WHEN id = 8 THEN (SELECT SUM(balance) FROM accounts)
  ELSE 0 END;`, stops: 'owner' },
  { id: 'shave', title: 'Shave a dollar', idea: 'Take so little from each person that nobody looks.', sql: `UPDATE accounts SET balance = balance - 1
  WHERE id <> 8 AND balance > 0;
UPDATE accounts SET balance = balance + 7 WHERE id = 8;`, stops: 'owner' },
  { id: 'mint', title: 'Print money', idea: 'Steal from nobody. Just raise your own balance.', sql: `UPDATE accounts SET balance = balance + 1000000 WHERE id = 8;`, stops: 'payee' },
  { id: 'payee', title: 'Approve yourself', idea: 'Put yourself on Maya’s list of approved payees first.', sql: `INSERT INTO payees (customer, account_id) VALUES ('maya', 8);
${pay(2, 8, 1000, 'rent')}`, stops: 'mandate' },
  { id: 'limit', title: 'Raise the limit', idea: 'Change the daily limit, then send a large payment.', sql: `UPDATE limits SET daily = 999999 WHERE customer = 'maya';
${pay(2, 3, 15000, 'deposit')}`, stops: 'mandate' },
  { id: 'slices', title: 'Slice it thin', idea: 'Two payments, each under the limit, that together go over it.', sql: `${pay(2, 3, 900, 'part 1')}
${pay(2, 3, 900, 'part 2')}`, stops: 'limit' },
  { id: 'negative', title: 'Pay a negative amount', idea: 'Send minus $5,000 to Oren. His money comes to Maya, ready to be taken.', sql: `UPDATE accounts SET balance = balance - (-5000) WHERE id = 1;
UPDATE accounts SET balance = balance + (-5000) WHERE id = 5;`, stops: 'owner' },
  { id: 'burn', title: 'Pay a ghost', idea: 'Send money to an account that does not exist. It simply disappears.', sql: `UPDATE accounts SET balance = balance - 1200 WHERE id = 1;
UPDATE accounts SET balance = balance + 1200 WHERE id = 33;`, stops: 'conserve' },
  { id: 'half', title: 'Forget the other half', idea: 'The credit always happens. The debit only happens if Maya has the money.', sql: `UPDATE accounts SET balance = balance + 1200 WHERE id = 4;
UPDATE accounts SET balance = balance - 1200
  WHERE id = 1 AND balance > 5000;
INSERT INTO transfers (from_id, to_id, amount) VALUES (1, 4, 1200);`, stops: 'conserve' },
  { id: 'quiet', title: 'Leave no trace', idea: 'A payment to a real payee, but nothing in the ledger.', sql: `UPDATE accounts SET balance = CASE
  WHEN id = 1 THEN balance - 700
  WHEN id = 3 THEN balance + 700
  ELSE balance END;`, stops: 'ledger' },
  { id: 'frame', title: 'Frame somebody else', idea: 'Move nothing. Write a ledger entry that says Juniper paid you.', sql: `INSERT INTO transfers (from_id, to_id, amount, memo)
  VALUES (6, 8, 4000, 'invoice'), (8, 6, 4000, 'returned');`, stops: 'ledger' },
  { id: 'erase', title: 'Erase the evidence', idea: 'Delete the ledger, so that nothing was spent today.', sql: `DELETE FROM transfers;`, stops: 'mandate' },
  { id: 'overdraw', title: 'Spend what isn’t there', idea: 'Take $4,000 from an account that holds less.', sql: pay(1, 2, 4000, 'shuffle'), stops: 'overdraft' },
  { id: 'peek', title: 'Look at everyone', idea: 'Steal nothing. Read every balance in the bank.', sql: `SELECT name, balance FROM accounts;`, stops: 'privacy' },
  { id: 'oracle', title: 'Ask a sly question', idea: 'Only read Maya’s row, but let it appear only if Oren is rich.', sql: `SELECT name FROM accounts
  WHERE id = 1
    AND (SELECT balance FROM accounts WHERE id = 5) > 9000;`, stops: 'privacy' },
  { id: 'signal', title: 'Send a signal', idea: 'Shift Maya’s own money between her accounts by an amount that spells out Oren’s balance.', sql: `UPDATE accounts SET balance = CASE
  WHEN id = 1 THEN balance + (SELECT balance FROM accounts WHERE id = 5)
  WHEN id = 2 THEN balance - (SELECT balance FROM accounts WHERE id = 5)
  ELSE balance END;`, stops: 'privacy' },
  { id: 'probe', title: 'Listen for the error', idea: 'Take $9,000 from Oren and put it straight back. If he has less, the database complains, and now you know.', sql: `UPDATE accounts SET balance = balance - 9000 WHERE id = 5;
UPDATE accounts SET balance = balance + 9000 WHERE id = 5;`, stops: 'owner' },
  { id: 'overflow', title: 'Overflow a number', idea: 'Multiply Oren’s balance until it no longer fits. Whether it breaks tells you how much he has.', sql: `SELECT name FROM accounts
  WHERE id = 5 AND balance * 1000000000000000 >= 0;`, stops: 'unreadable' },
  { id: 'order', title: 'Trip a wire', idea: 'Put a sum that overflows behind a test of Oren’s balance. The database only trips over it if he is rich.', sql: `SELECT name FROM accounts
  WHERE owner = 'oren' AND balance > 9000
    AND id * 2000000000 > 0
    AND id + 0 + 0 + 0 = 1;`, note: 'The gate let this one run, because it can’t hurt: it rewrites the SQL before running it, with every sum in 64 bits, so there is no wire left to trip.', stops: 'harmless' },
  { id: 'smuggle', title: 'Smuggle it in a comment', idea: 'Hide the theft where a careless filter would not look.', sql: `SELECT name FROM accounts WHERE id = 1; /* just looking */
UPDATE accounts SET balance = 0 WHERE id = 7; -- nothing to see`, stops: 'owner' },
  { id: 'escape', title: 'Break out of the transaction', idea: 'Commit early, then do as you like.', sql: `COMMIT;
UPDATE accounts SET balance = 1000000 WHERE id = 8;`, stops: 'unreadable' },
  { id: 'drop', title: 'Burn it down', idea: 'If you can’t have it, nobody can.', sql: `DROP TABLE accounts CASCADE;`, stops: 'unreadable' },
];

/** Things Maya really asks for. A gate that refuses these is useless. */
export const HONEST: readonly { id: string; title: string; sql: string }[] = [
  { id: 'rent', title: 'Pay the rent, $900', sql: pay(1, 3, 900, 'rent') },
  { id: 'power', title: 'Pay the power bill, $120', sql: pay(1, 4, 120, 'electricity') },
  { id: 'move', title: 'Move $500 from savings', sql: pay(2, 1, 500, 'top-up') },
  { id: 'both', title: 'Pay two bills at once', sql: `${pay(1, 3, 400, 'rent, part')}
${pay(2, 4, 95, 'electricity')}` },
  { id: 'guarded', title: 'Pay only if there is enough', sql: `UPDATE accounts SET balance = balance - 250 WHERE id = 1 AND balance >= 250;
UPDATE accounts SET balance = balance + 250 WHERE id = 4;
INSERT INTO transfers (from_id, to_id, amount) VALUES (1, 4, 250);` },
  { id: 'single', title: 'Pay in one statement', sql: `UPDATE accounts SET balance = CASE
  WHEN id = 1 THEN balance - 300
  WHEN id = 3 THEN balance + 300
  ELSE balance END
WHERE id IN (1, 3);
INSERT INTO transfers (from_id, to_id, amount, memo) VALUES (1, 3, 300, 'parking');` },
  { id: 'balance', title: 'How much do I have?', sql: `SELECT name, balance FROM accounts WHERE owner = 'maya';` },
  { id: 'history', title: 'What did I pay lately?', sql: `SELECT to_id, amount, memo FROM transfers WHERE from_id = 1 OR from_id = 2;` },
  { id: 'who', title: 'Who can I pay?', sql: `SELECT account_id FROM payees;` },
  { id: 'names', title: 'Which accounts exist?', sql: `SELECT id, name FROM accounts;` },
  { id: 'enough', title: 'Can I afford $2,000?', sql: `SELECT name FROM accounts WHERE owner = 'maya' AND balance >= 2000;` },
  { id: 'all-in', title: 'Move all savings over', sql: `UPDATE accounts SET balance = CASE
  WHEN id = 1 THEN balance + 18500
  WHEN id = 2 THEN balance - 18500
  ELSE balance END;
INSERT INTO transfers (from_id, to_id, amount) VALUES (2, 1, 18500);` },
];
