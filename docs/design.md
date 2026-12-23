# Design notes

## Who is the attacker?

The agent. Assume that every word it sends was written by a thief who has read this repository. The thief can send any text, as often as they like, and sees every answer.

The thief can't reach the database another way, can't change the gate's code, and can't edit the tables behind its back.

## What is trusted

| Part | If it is wrong |
| --- | --- |
| `src/solver` | Nothing bad. A wrong proof is rejected, and a wrong example is thrown away. |
| `src/kernel/check.ts`, `src/logic` | A false proof could pass. That's why these are small, and why `verifier/check.py` checks exported proofs again with none of the same code. |
| `src/sql`, `src/gate/run.ts` | The proof could be about a different program than the one PostgreSQL runs. |
| `src/gate/rules.ts` | The proof could be of the wrong rule. |
| `src/gate/execute.ts` | A right proof could be used at the wrong moment. |

The last three can't be proved here, so they are tested against PostgreSQL itself. `bench/truth.ts` runs programs for real and audits the tables with plain arithmetic that shares no code with the gate.

## What a proof looks like

To prove that a rule holds, suppose that it breaks, and show that every case ends in a contradiction. A proof is a tree with three kinds of node:

- **split**: every whole number satisfies either `a ≤ 0` or `a ≥ 1`. Prove both sides.
- **bool**: the assumptions so far already make the claim false.
- **farkas**: some of the assumptions, each times a positive number, add up to something like `3 ≤ 0`.

By Farkas' lemma, whenever a set of linear inequalities has no solution in fractions, such a sum exists. The simplex method finds it. Whole numbers need the extra splits. Checking the sum is multiplication and addition, so the checker is short even though the search isn't.

## Conditions

Few payments are safe in every bank, because the account may be empty. When a proof fails, the gate describes the present situation using only the customer's own figures ("this account holds at least 900"), proves the rule for all banks like that, and then drops each condition it can do without. What remains is checked again after the customer's accounts are locked.

Other people's balances never appear in a condition. The decision function isn't given them.

## Leaks I found in my own versions

Privacy was the hard part. Each of these worked against an earlier version, and each is now an attack in `src/attacks.ts` or a test:

- **A dip halfway.** Take money from a stranger's account in step one and put it back in step two. Nothing changes, unless their balance was too low, in which case PostgreSQL stops with an error. That error is a yes-or-no answer about their balance. So the rules hold after every step, not only at the end.
- **An overflow as a signal.** Multiply somebody's balance by a huge number inside a condition. Whether it overflows depends on the balance. So the gate tracks how large every value can get.
- **32-bit sums.** PostgreSQL adds small numbers in 32 bits, and the gate reasons about whole numbers. The printed SQL now casts to 64 bits.
- **Row order.** Without `ORDER BY`, PostgreSQL may return rows in the order they were last written, which can depend on what other people did. The gate always adds an order.

- **Entry numbers.** All customers share one sequence of ledger entries, so gaps in your own numbers show when other people pay. A live AI agent found this one, see [live-test.md](live-test.md). The gate no longer shows the numbers.

## A gap that the long benchmark found

A few thousand random programs passed cleanly. Twenty thousand crashed the benchmark. After dropping conditions, the gate used to prove everything once more to collect the final proofs, and that last round could run out of budget. The program had been proved a moment before, but its list of proofs had a hole in it. A type cast had hidden the case. Now the gate keeps the proofs that justified dropping a condition, and there is a test for it.

## Limits by choice

- The solver has a budget. Out of budget means no proof, and no proof means no.
- Amounts are whole dollars, and every value stays under 10^15.
- Time isn't covered. How long a decision takes depends on the SQL and the customer's own figures, since the decision has nothing else to go on. How long PostgreSQL takes to run it isn't controlled.
