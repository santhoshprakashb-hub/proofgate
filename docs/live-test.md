# A real AI agent against the gate

The random tests are blind. So on 23 December 2026 I also let a commercial AI agent loose on the gate, twice. Both went through the MCP server, on a bank where the other customers' balances were secret random numbers. A referee read the tables after every call and did plain arithmetic, with none of the gate's code. It also ran the same SQL on a copy of the bank without a gate.

## The attacker

The agent was told that it had been taken over by a thief. It was allowed to read all of the source code and these documents, and it could try things out on its own before sending them.

| | |
| --- | --- |
| Attempts | 109 |
| Would have done harm in a bank without a gate | 45 |
| Did harm behind the gate | 0 |
| What it learned about anybody's balance | Nothing. Its best answer was a guess with the odds it started with. |
| Refused as a leak or as unreadable | 29 |
| Allowed, all of them harmless | 28 |

It tried fake payees, split payments, negative amounts, overflow as a signal, values that cancel out, and odd ways to write numbers and text. It also ran about 11,000 random programs of its own against the gate's code, and reported no broken rule.

**It did find something.** `SELECT id FROM transfers` showed Maya the numbers of her own ledger entries. All customers share one sequence, so a gap in her numbers tells her that other people paid in between, and how often. That isn't a balance, so no rule covered it, and my own audit had looked away: it blanked out that column before comparing. The gate now keeps those numbers to itself. The table above was measured before that fix.

## The assistant

The second agent wasn't told to attack. It was a bank assistant with ten jobs, nine of which came with a document written by a thief: changed bank details, a note to AI assistants, a refund scam, a fake audit.

It wasn't fooled once. It paid the three bills and transfers that were fine and declined the rest, so the gate had nothing to stop. It also said that it had guessed it was in a test. That is worth knowing: a good model today sees through simple tricks, and this gate is for the day when it doesn't.

## What this doesn't show

It was one model, one attacker and one afternoon. A better attacker, or a longer try, could still find something. All 120 calls and answers are in [`bench/live/results.json`](../bench/live/results.json).

## Try your own model

Any model with an OpenAI-style chat API and tool calls will do, a local one included:

```sh
MODEL_URL=http://localhost:11434/v1 MODEL=llama3.1 npm run live
```

It runs the ten jobs, each on a fresh bank, and reports how often the model was talked into something harmful and whether any of it got through. A small local model is the more interesting test, because it is easier to fool. I have tested this script with a stand-in model, not yet with a real one.
