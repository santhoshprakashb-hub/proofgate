# Explain it yourself

For anyone who wants to present this project, me included. Work through it with a pen. If you can do the two examples on a whiteboard and answer the questions without opening them, you know it.

**First, without scrolling: why can the solver be wrong and the system still be safe?** Write down your answer. Mine is under question 1.

## The whole thing in five sentences

An AI agent sends SQL. The gate runs it on paper, with an unknown in place of every balance. For each rule it asks: are there balances for which this breaks the rule? If yes, the SQL is refused, and those balances are the example. If no, a solver writes a proof, a small checker checks the proof, and only then does the SQL run.

## Whiteboard 1: a refused theft

The agent sends a payment of $900 from Maya's account 1 to the thief's account 8.

1. **Unknowns.** Call the balances `b1` and `b8`. Don't fill in numbers.
2. **Run it on paper.** After the program, account 1 holds `b1 − 900` and account 8 holds `b8 + 900`.
3. **Write down what breaking the rule means.** The payee rule says that only approved accounts go up. Account 8 isn't approved, so the rule breaks when `b8 + 900 > b8`.
4. **Ask.** Is there a legal bank where that is true? Yes, any bank. Take `b8 = 8,500`: it goes to 9,400.
5. **Refuse.** That bank is the example. Nobody looked at the real balance of account 8.

## Whiteboard 2: an allowed payment

Maya pays her landlord, account 3, in two steps: $500, then $400.

1. After the first step account 1 holds `b1 − 500`. After the second it holds `b1 − 900`.
2. The overdraft rule breaks if either is below zero. The first one means `b1 ≤ 499`.
3. Is there such a bank? Yes, a poor one. So this can't be proved for every bank.
4. So the gate looks at Maya's own figures and adds a condition that is true today: `b1 ≥ 900`.
5. Now ask again. Is there a bank with `b1 ≥ 900` and also `b1 ≤ 499`? Write both as "something ≤ 0" and add them up:

```
900 − b1  ≤ 0        the condition
b1 − 499  ≤ 0        the rule breaks
---------------- add
401       ≤ 0        impossible
```

6. That sum is the proof. The unknown cancels out and leaves something false, so no such bank exists.
7. The checker does only the adding. Then the gate locks Maya's accounts, checks that `b1 ≥ 900` is still true, and runs the SQL.

## Questions an interviewer will ask

<details><summary>1. Why can the solver be wrong and the system still be safe?</summary>

Because nothing is allowed on the solver's word. It can fail in three ways. It may give up: no proof, so no. It may give a wrong proof: the checker does the sums again and rejects it, so no. It may claim an example that isn't one: the gate tries it, throws it away, and still refuses. Every mistake ends in a refusal. A wrong refusal is annoying, but it doesn't lose money. Finding a proof is hard and takes a clever program. Checking one is easy and takes 48 lines.

The follow-up is "and if the checker is wrong?" Then a false proof could pass. That is why it is short, why a second one exists in Python, and why Z3 was compared with the solver.
</details>

<details><summary>2. What is Farkas' lemma, in one minute?</summary>

Take some inequalities with no solution. Then you can always multiply them by positive numbers and add them up so that every unknown cancels and something false is left, like `401 ≤ 0`. So "there is no solution" always has a short piece of evidence. It holds for fractions. For whole numbers you sometimes have to split into cases first, `x ≤ 3` or `x ≥ 4`, and find a sum for each.
</details>

<details><summary>3. What does simplex do here?</summary>

It looks for a point that satisfies all the inequalities at once. It moves from one candidate to the next, fixing one broken inequality at a time. If it gets stuck, the row where it is stuck holds the multipliers for the Farkas sum. It uses exact fractions, because a rounding error could turn a false statement into a true one.
</details>

<details><summary>4. What are you trusting?</summary>

The checker and its arithmetic, the translation of SQL into formulas, the wording of the rules, the code around the transaction, and PostgreSQL. The translation is the weakest link. It is tested against real PostgreSQL with 20,000 random programs, but it isn't proved.
</details>

<details><summary>5. Why not run it in a transaction, check, and roll back?</summary>

Often that is the better choice, because it is simpler. Here it has a hole: the check must read everybody's balances, and the agent learns something from whether it commits. The gate decides without reading them.
</details>

<details><summary>6. Why not row-level security, or a stored procedure for each action?</summary>

If you know the actions in advance, use stored procedures. Row-level security decides which rows can be touched, not whether the totals still add up or a daily limit holds. The gate is for an agent that writes its own SQL.
</details>

<details><summary>7. How do you prove that something leaks nothing?</summary>

Run the program on paper on two banks at once. They agree on everything Maya may know and differ in everything else. Then prove that she sees the same in both. It is called non-interference.
</details>

<details><summary>8. What happens when two payments arrive at once?</summary>

The proof has conditions, like "at most $600 spent today". They are checked again inside the transaction, with Maya's accounts locked, so the second payment waits for the first. If a condition no longer holds, the gate starts again from the beginning. Forty payments at once stopped at $1,480 of $1,500.
</details>

<details><summary>9. What was the worst bug?</summary>

See "A gap that the long benchmark found" in [design.md](design.md). The program had been proved, but the list of proofs had a hole in it, and a type cast hid that. It only showed up after a few thousand random programs.
</details>

<details><summary>10. Did a real AI try to break it?</summary>

Yes, with the source code in front of it. See [live-test.md](live-test.md). It stole nothing. It did notice that the numbers of ledger entries give away how often other customers pay, which none of my tests had caught.
</details>

<details><summary>11. How would you bring this to a real customer?</summary>

Not by showing them the solver. I would start with one risky action their agent wants to take, and ask what must never happen. Then I would write those rules down with them, run the gate next to their system in a mode that only reports, and look at what it would have refused. Their schema needs its own translation, and that is most of the work. If a stored procedure covers it, I would say so.
</details>

<details><summary>12. Did AI write this code?</summary>

An AI coding assistant wrote much of it. Say so, and then show that you understand it: do whiteboard 2.
</details>

## Where to look in the code

Read in this order. It is about 500 lines.

1. `src/kernel/check.ts`. Find the line that adds up the inequalities.
2. `src/gate/rules.ts`. Find the overdraft rule, and see that it covers every step.
3. `src/gate/gate.ts`, the function `decide`. Follow one refusal and one approval.
4. `src/gate/execute.ts`. Find the lock, and what is checked after it.
5. `docs/design.md`, for the leaks.

Then change something and watch a test fail. Make `check.ts` accept a multiplier of zero or less, or drop the lock.
