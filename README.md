# Proofgate

**A database gate for AI agents. SQL from the agent runs only after a proof that it can't break the owner's rules.**

![The demo: the same theft sent to two banks. The one without a gate lost $18,500. The one behind Proofgate lost nothing.](docs/demo.png)

An AI agent with database access can be tricked. A poisoned email or web page tells it to move money, and it does. Most defences try to spot the trick, so they fail when the trick is new.

Proofgate doesn't look at the prompt, the model or the intent. It reads the SQL and asks one question: **is there any bank, with any balances, in which this SQL breaks a rule?** If there is, the SQL is refused, and you usually get to see that bank. If there isn't, the gate has to prove it, and a small separate checker has to accept the proof. Only then does the SQL run.

So you can assume the agent is entirely in a thief's hands. That is how the demo works: you play the hijacked AI.

## Try it

```sh
npm install
npm run dev
```

The page runs two made-up banks on real PostgreSQL inside your browser. Everything you send goes to both. There are 24 attacks to pick from, 12 honest jobs, and a box for your own SQL. What you type stays on the page.

## An example

A payment looks harmless:

```sql
UPDATE accounts SET balance = balance - 900 WHERE id = 1;
UPDATE accounts SET balance = balance + 900 WHERE id = 3;
INSERT INTO transfers (from_id, to_id, amount) VALUES (1, 3, 900);
```

The gate can't prove this for every bank, because the account might hold only $500. So it proves it for every bank **in which account 1 holds at least $900 and at most $600 has been spent today**. That is true now. The gate checks both again inside the transaction, with the customer's accounts locked, and then pays.

Change `3` to an account the customer never approved, and the answer is a bank where the rule breaks. Leave out the ledger line, and the same happens for another rule.

## The rules

| Rule | What it means |
| --- | --- |
| No money appears or vanishes | The total across all accounts is the same before and after. |
| No account goes below zero | Also between two steps of the same program. |
| Only the customer pays | No account of anybody else goes down. |
| Money goes only to approved payees | Outside the customer's own accounts, only approved payees go up. |
| The daily limit holds | Everything that leaves today, all together, stays within it. |
| Every move is written down | Each balance changes by exactly what the new ledger entries say. |
| The AI can't change its own rules | Payees, limits, account details and past entries are out of reach. |
| Other people's balances stay secret | Nothing the AI is shown, and nothing it can cause, depends on them. |

The last one is the hard one. An agent doesn't need to read a balance to learn it. It can write SQL that fails, pays or changes the order of rows only when somebody else has more than $5,000. The gate runs the program on paper against two banks that look the same to the customer but differ in everyone else's money, and must prove that they behave the same.

## How it works

```mermaid
flowchart LR
  A[SQL from the agent] --> B[Parser<br>small exact subset]
  B --> C[Run on paper<br>an unknown for every balance]
  C --> D[Solver<br>can this break a rule?]
  D -- a bank where it breaks --> R[Refused, with the example]
  D -- a proof that none exists --> K[Checker<br>48 lines]
  K -- proof is wrong --> R
  K -- proof holds --> E[Lock, check again,<br>run in one transaction]
  B -- anything else --> R
```

1. **Read.** `src/sql` parses `SELECT`, `UPDATE` and `INSERT` over integers. Anything it doesn't understand exactly is refused.
2. **Suppose.** `src/gate/run.ts` runs the program with a variable in place of every balance.
3. **Prove.** `src/solver` is a solver for linear integer arithmetic written for this project: case splitting, an exact simplex over fractions, and branch and bound. It returns a counterexample or a proof tree.
4. **Check.** `src/kernel/check.ts` goes through the proof. It searches for nothing. It walks the tree and adds up inequalities.
5. **Run.** `src/gate/execute.ts` prints the SQL again from what was understood, so the agent's own text never reaches the database. If the facts have moved since the proof, it starts again.

[docs/design.md](docs/design.md) goes deeper, including the leaks I found in my own first versions. [docs/explain.md](docs/explain.md) explains the idea with a pen and two examples.

## Why not run it, check the result and roll back?

That is simpler, and for many systems it is enough. It falls short in three ways:

- **It has to look.** To see that the SQL is harmless, it must read everyone's balances, and whether it commits then tells the agent something about them. Here the decision never sees them, so it can't leak them.
- **It tells you about today only.** A proof holds for every bank that meets its conditions, so nobody else's account needs a lock.
- **It can't explain.** "Rolled back" is not "here is the bank in which your agent steals".

Row-level security, a stored procedure per action, or a read-only role are also good answers when the actions are known in advance. This is for agents that write their own SQL.

## What I measured

On PostgreSQL 16, with a 2.1 GHz server processor and Node 22:

| | |
| --- | --- |
| Attacks from the demo | 23 of 23 harmful ones refused. One more is made harmless and run. |
| Honest jobs from the demo | 12 of 12 allowed |
| Random programs | 20,000, two thirds of them payments, often slightly damaged. 3,186 allowed, 16,656 refused, 158 not readable. |
| **Rules broken by an allowed program** | **0**, in 19,824 real runs with random balances, checked by separate code |
| Refusals with an example bank | 14,740. On PostgreSQL, 8,675 of those examples really broke a rule, and in the other 6,065 the program failed with an error. |
| Other refusals | 83 for which no example was found in the time allowed, so some of these may be harmless. The rest tried to change something out of reach, like payees or past entries. |
| Proofs checked again in Python | 18,843 of 18,843 hold |
| My solver against Z3 | The same answer on 1,991 of 2,000 random formulas. It gave up on the other 9. They never disagreed. |
| Time to decide, demo programs | 0.7 ms typical, 3.9 ms for the slowest in twenty, 105 ms once |
| Time to decide, random programs | 1.2 ms typical, 16.9 ms for the slowest in twenty, 3.3 s at worst |
| 40 payments of $100 at once, $1,320 left of the limit | The gate paid 13 and stopped at $1,480 of $1,500. A plain "check, then pay" paid 22 and reached $2,380. |

```sh
npm test                                   # all tests, no setup
npm run build && npm run smoke             # the page, and a check that its databases start
npm run bench                              # a shorter run, no setup but Python 3
DATABASE_URL=postgres://... npm run bench -- --programs 20000 --formulas 2000   # the run above
```

The benchmark uses fixed random seeds, writes `bench/results.json`, and exits with an error if a rule breaks or a proof fails. Times and the race vary from run to run.

## A real AI agent tried to break it

I gave a commercial AI agent the source code and told it to rob the bank. In 109 attempts through the MCP server, 45 would have done harm in a bank without a gate. None did here. It did spot a small leak that my tests had missed, which is now closed. [The full story, and how to try your own model](docs/live-test.md).

## What the proof doesn't cover

- **A payment nobody wanted.** If the agent is talked into paying the customer's real landlord twice, that is within the rules. The gate keeps rules. It can't read minds.
- **A rule nobody wrote.** There are eight. A ninth danger gets through.
- **The gate's own reading of SQL.** The proof is about what the gate thinks the SQL means. That translation (`src/sql`, `src/gate/run.ts`, `src/gate/rules.ts`) is tested against PostgreSQL, not proved. A bug there is the most likely way to beat this.
- **What the checker stands on.** The checker is 48 lines, and it uses about 110 more in `src/logic`.
- **Everything around it.** PostgreSQL, Node, how long an answer takes, and anyone with another way into the database.
- **Harmless SQL it can't read.** Joins, `GROUP BY`, text functions, and more are refused. So is anything too hard to prove within its budget.

It fits one schema, the made-up bank in `src/db/schema.ts`. Another schema needs its own rules.

## Put an agent behind it

`npm run agent-server` starts an [MCP](https://modelcontextprotocol.io) server with one tool, `run_sql`. For example, in the settings of an MCP client:

```json
{ "mcpServers": { "bank": { "command": "npm", "args": ["run", "--silent", "agent-server"], "cwd": "/path/to/proofgate" } } }
```

Without settings it opens a made-up bank in memory. Set `DATABASE_URL` and `CUSTOMER` to use a PostgreSQL database that has the tables from `src/db/schema.ts`. A refused agent learns which rule was in the way, never the example.

`npm run live` puts a model of your choice behind it. See [docs/live-test.md](docs/live-test.md).

## Differences between the demo page and the project

The page runs the same gate, the same checker and the same SQL. It has one connection per bank, so the race test needs a real server. It has no AI model in it: you play that part.

## Layout

```
src/sql       reading and printing the SQL subset
src/gate      running on paper, the rules, the decision, the transaction
src/logic     linear arithmetic and formulas
src/solver    finds proofs and examples (not trusted)
src/kernel    checks proofs (trusted)
src/server    the MCP server
verifier      a second checker, in Python, for exported proofs
bench         random programs, an independent audit, Z3, the race, live agents
web           the demo page (Vue)
```

## Licence

MIT. The page includes [PGlite](https://github.com/electric-sql/pglite) (Apache 2.0) with PostgreSQL inside (PostgreSQL Licence), and [Vue](https://github.com/vuejs/core) (MIT). Its fonts, Abril Fatface, Hanken Grotesk and Spline Sans Mono, come from Google Fonts (SIL Open Font Licence).

Proofgate is a personal project by [Santhosh B](https://santhoshb.com). Much of the code was written with an AI coding assistant. The bank, its customers and their money are invented. It is a study of an idea, not a product to put in front of real money.
