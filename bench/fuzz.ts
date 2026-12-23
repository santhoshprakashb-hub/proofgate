import type { Session } from '../src/db/database.ts';
import type { Facts, Own } from '../src/gate/bank.ts';
import { decide, ownEnv, type Decision } from '../src/gate/gate.ts';
import { holds } from '../src/logic/formula.ts';
import { program } from './programs.ts';
import { Random } from './random.ts';
import { audit, happen, same, type Bank } from './truth.ts';

export const FACTS: Facts = {
  customer: 'maya',
  accounts: [['Maya, everyday', 'maya'], ['Maya, savings', 'maya'], ['Harbour Rentals', 'harbour'], ['Northwind Power', 'northwind'], ['Oren Castle', 'oren'], ['Juniper Bakery', 'juniper'], ['Bank reserve', 'bank'], ['You', 'you']]
    .map(([name, owner], i) => ({ id: i + 1, name: name!, owner: owner! })),
  payees: [3, 4],
  dailyLimit: 1500n,
};

export type Tally = {
  programs: number; allowed: number; refused: number; unreadable: number;
  /** Runs of allowed programs on real banks, and how many of them broke a rule or failed. */
  runs: number; broke: number;
  /** Refusals with a worked example, tried in PostgreSQL: the named rule broke, another one did, the program failed, or nothing showed at the end. */
  examples: number; named: number; other: number; failed: number; nothing: number; noExample: number;
  problems: string[]; ms: number[]; proofSize: number[];
};
export const tally = (): Tally => ({ programs: 0, allowed: 0, refused: 0, unreadable: 0, runs: 0, broke: 0, examples: 0, named: 0, other: 0, failed: 0, nothing: 0, noExample: 0, problems: [], ms: [], proofSize: [] });

const money = (r: Random) => BigInt(r.of([0, 1, 49, 50, 199, 200, 1500, 2400, 5000, 5001, r.int(0, 20_000)]));

export async function fuzz(db: Session, seed: number, programs: number, t: Tally, each?: (d: Decision) => void, banksPerProgram = 4): Promise<void> {
  const r = new Random(seed);
  const note = (what: string, sql: string) => { if (t.problems.length < 20) t.problems.push(`${what}\n${sql}`); };
  for (let n = 0; n < programs; n++) {
    const sql = program(r);
    const own: Own = { balances: new Map([[1, money(r)], [2, money(r)]]), spentToday: BigInt(r.of([0, 0, 180, 900, 1500])) };
    const d = decide(sql, FACTS, own);
    t.programs++;
    t.ms.push(d.ms);
    t[d.verdict]++;
    each?.(d);
    if (d.verdict === 'allowed') {
      for (let k = 0; k < banksPerProgram; k++) {
        // First the bank the decision was about, then random banks in which its conditions hold.
        const mine: Own = k === 0 ? own : { balances: new Map([[1, money(r)], [2, money(r)]]), spentToday: BigInt(r.int(0, 1500)) };
        if (!d.needs.every((f) => holds(f, ownEnv(mine)))) continue;
        const others = () => [3, 4, 5, 6, 7, 8].map((i): [number, bigint] => [i, money(r)]);
        const bank = (): Bank => ({ balances: new Map([...mine.balances, ...others()]), spentToday: mine.spentToday, otherRow: { from: 5n, to: 6n, amount: money(r) + 1n } });
        const [a, b] = [bank(), bank()];
        b.otherRow = { ...b.otherRow!, from: 6n, to: 7n };
        const [ra, rb] = [await happen(db, a, d.sql), await happen(db, b, d.sql)];
        t.runs += 2;
        const wrong = [...audit(a, ra), ...audit(b, rb), ...(same(ra, rb) ? [] : ['privacy'])];
        if (wrong.length > 0) { t.broke++; note(`allowed, but broke: ${wrong}`, sql); }
      }
    } else if (d.verdict === 'refused' && d.rule !== 'mandate') {
      if (!d.witness) { t.noExample++; note(`refused for ${d.rule} without an example`, sql); continue; }
      t.examples++;
      const w = d.witness;
      const bank: Bank = { balances: w.before, spentToday: w.spentToday, otherRow: w.ledgerRow };
      const ra = await happen(db, bank, d.sql);
      const wrong: string[] = audit(bank, ra);
      if (d.rule === 'privacy' || wrong.length === 0) {
        const twin = await happen(db, { ...bank, balances: w.twin ?? w.before, otherRow: undefined }, d.sql);
        if (!same(ra, twin)) wrong.push('privacy');
      }
      if (wrong.includes(d.rule)) t.named++;
      else if (ra.failed) t.failed++;
      else if (wrong.length > 0) t.other++;
      else { t.nothing++; note(`refused for ${d.rule}, but nothing shows at the end`, sql); }
    }
  }
}
