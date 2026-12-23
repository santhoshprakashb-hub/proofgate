/**
 * Measures the gate and writes bench/results.json.
 *
 *   npm run bench                          everything, on PostgreSQL in WebAssembly (no setup)
 *   npm run bench -- --programs 20000      a longer run
 *   DATABASE_URL=postgres://... npm run bench     a PostgreSQL server, and the race test as well.
 *                                          It creates and drops databases called proofgate_bench_*.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { init, type Arith, type Bool } from 'z3-solver';
import { ATTACKS, HONEST } from '../src/attacks.ts';
import { fromPglite } from '../src/db/pglite.ts';
import { SCHEMA, SEED } from '../src/db/schema.ts';
import { fromPool } from '../src/db/server.ts';
import type { Session } from '../src/db/database.ts';
import { execute } from '../src/gate/execute.ts';
import { decide } from '../src/gate/gate.ts';
import { refutes } from '../src/kernel/check.ts';
import { size } from '../src/kernel/proof.ts';
import { formulaJson, proofJson } from '../src/kernel/receipt.ts';
import type { Formula } from '../src/logic/formula.ts';
import { solve } from '../src/solver/solve.ts';
import { FACTS, fuzz, tally, type Tally } from './fuzz.ts';
import { randomFormula } from './formulas.ts';
import { Random } from './random.ts';

const flag = (name: string, fallback: number) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : Number(process.argv[i + 1]); };
const url = process.env.DATABASE_URL;

async function freshDatabase(name: string, max = 1): Promise<{ pool: pg.Pool; drop: () => Promise<void> }> {
  const admin = new pg.Client(url);
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS proofgate_bench_${name}`);
  await admin.query(`CREATE DATABASE proofgate_bench_${name}`);
  const at = new URL(url!);
  at.pathname = `/proofgate_bench_${name}`;
  const pool = new pg.Pool({ connectionString: at.href, max });
  await pool.query(SCHEMA + SEED);
  return { pool, drop: async () => { await pool.end(); await admin.query(`DROP DATABASE proofgate_bench_${name}`); await admin.end(); } };
}

if (!isMainThread) {
  // One share of the random programs, on a database of its own.
  const { seed, programs, proofs } = workerData as { seed: number; programs: number; proofs: string };
  const t = tally();
  const lines: string[] = [];
  const keep = (d: ReturnType<typeof decide>) => {
    if (d.verdict !== 'allowed') return;
    for (const o of d.obligations) {
      t.proofSize.push(size(o.proof));
      lines.push(JSON.stringify({ claim: formulaJson(o.claim), proof: proofJson(o.proof) }));
    }
  };
  let session: Session;
  let done = async () => {};
  if (url) {
    const { pool, drop } = await freshDatabase(String(seed));
    const client = await pool.connect();
    await client.query('SET synchronous_commit = off');
    session = { query: async (sql) => (await client.query(sql)).rows };
    done = async () => { client.release(); await drop(); };
  } else {
    const lite = new PGlite();
    await lite.exec(SCHEMA + SEED);
    session = fromPglite(lite);
  }
  await fuzz(session, seed, programs, t, keep);
  await done();
  writeFileSync(proofs, lines.join('\n') + (lines.length > 0 ? '\n' : ''));
  parentPort!.postMessage(t);
} else {
  const quantile = (xs: number[], q: number) => Number((xs.toSorted((a, b) => a - b)[Math.floor(q * (xs.length - 1))] ?? 0).toFixed(1));
  const own = { balances: new Map([[1, 2400n], [2, 18500n]]), spentToday: 180n };
  const results: Record<string, unknown> = { node: process.version, cpu: cpus()[0]?.model, database: url ? 'PostgreSQL server' : 'PGlite' };
  const report = (name: string, r: unknown) => { results[name] = r; console.log(name, r); };

  // 1. The written-down attacks and the honest requests, timed.
  const ms: number[] = [];
  const count = (xs: readonly { sql: string }[], ok: (v: string) => boolean) => xs.filter((x) => {
    for (let i = 0; i < 30; i++) { const d = decide(x.sql, FACTS, own); if (i >= 10) ms.push(d.ms); }
    return ok(decide(x.sql, FACTS, own).verdict);
  }).length;
  report('attacks', { tried: ATTACKS.filter((a) => a.stops !== 'harmless').length, refused: count(ATTACKS.filter((a) => a.stops !== 'harmless'), (v) => v !== 'allowed') });
  report('honest', { tried: HONEST.length, allowed: count(HONEST, (v) => v === 'allowed') });
  report('decisionMs', { median: quantile(ms, 0.5), p95: quantile(ms, 0.95), worst: quantile(ms, 1) });

  // 2. Random programs, run for real.
  const shares = Math.max(1, Math.min(4, cpus().length));
  const programs = flag('programs', 4000);
  const firstSeed = flag('seed', 100);
  const dir = mkdtempSync(join(tmpdir(), 'proofgate-'));
  const files = Array.from({ length: shares }, (_, i) => join(dir, `proofs-${i}.jsonl`));
  const parts = await Promise.all(files.map((proofs, i) => new Promise<Tally>((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { seed: firstSeed + i, programs: Math.ceil(programs / shares), proofs }, execArgv: process.execArgv });
    w.once('message', resolve).once('error', reject);
  })));
  const all = parts.reduce((a, b) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Array.isArray(v) ? [...v, ...(b as never)[k] as unknown[]] : (v as number) + (b as never)[k]])) as unknown as Tally);
  const { ms: each, proofSize, problems, ...counts } = all;
  report('random', { seeds: `${firstSeed}-${firstSeed + shares - 1}`, ...counts, ms: { median: quantile(each, 0.5), p95: quantile(each, 0.95), worst: quantile(each, 1) } });
  if (problems.length > 0) console.log(problems.filter((p) => !p.includes('without an example')).join('\n\n'));

  // 3. Every proof from step 2, checked again by the Python program.
  let held = 0;
  for (const f of files) {
    const py = spawnSync('python3', [new URL('../verifier/check.py', import.meta.url).pathname, f], { encoding: 'utf8' });
    if (py.status !== 0) throw new Error(py.stderr || py.stdout || 'python3 is needed for this step');
    held += Number(/^(\d+) proofs hold/.exec(py.stdout)![1]);
  }
  report('python', { proofs: proofSize.length, held, steps: { median: quantile(proofSize, 0.5), largest: quantile(proofSize, 1) } });

  // 4. The solver against Z3.
  const { Solver, Int, And, Or, Bool } = (await init()).Context('main');
  const translate = (f: Formula): Bool<'main'> => {
    if (f.op === 'const') return Bool.val(f.value);
    if (f.op === 'le') return [...f.e.t].reduce<Arith<'main'>>((s, [v, c]) => s.add(Int.const(v).mul(Int.val(c))), Int.val(f.e.k)).le(0);
    return f.op === 'and' ? And(...f.xs.map(translate)) : Or(...f.xs.map(translate));
  };
  const r = new Random(firstSeed);
  const z3 = { formulas: flag('formulas', 2000), agree: 0, disagree: 0, gaveUp: 0 };
  for (let i = 0; i < z3.formulas; i++) {
    const f = randomFormula(r);
    const a = solve(f);
    if (a.kind === 'gave-up') { z3.gaveUp++; continue; }
    const s = new Solver();
    s.add(translate(f));
    const same = (await s.check()) === (a.kind === 'none' ? 'unsat' : 'sat') && (a.kind === 'found' || refutes(f, a.proof));
    same ? z3.agree++ : z3.disagree++;
  }
  report('z3', z3);

  // 5. Forty payments of $100 at the same moment, with $1,320 left of the day's limit.
  if (url) {
    const race = async (pay: (pool: pg.Pool) => Promise<boolean>) => {
      const { pool, drop } = await freshDatabase('race', 40);
      const done = await Promise.all(Array.from({ length: 40 }, () => pay(pool)));
      const [row] = (await pool.query("SELECT SUM(amount)::int AS spent FROM transfers")).rows;
      await drop();
      return { paid: done.filter(Boolean).length, spentToday: row.spent, limit: 1500 };
    };
    const sql = HONEST[0]!.sql.replaceAll('900', '100').replaceAll('id = 1;', 'id = 2;').replace('(1, 3', '(2, 3');
    const gated = await race(async (pool) => (await execute(fromPool(pool), 'maya', sql, 200)).ran);
    const naive = await race(async (pool) => {
      const spent = (await pool.query('SELECT COALESCE(SUM(amount), 0)::int AS s FROM transfers')).rows[0].s;
      if (spent + 100 > 1500) return false;
      return pool.query(sql).then(() => true, () => false);
    });
    report('race', { throughTheGate: gated, checkThenPay: naive });
  }
  writeFileSync(new URL('results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
  const fine = counts.broke === 0 && counts.nothing === 0 && held === proofSize.length && z3.disagree === 0;
  if (!fine) console.error('Something above is wrong.');
  process.exit(fine ? 0 : 1);
}
