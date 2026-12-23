#!/usr/bin/env python3
"""A second, independent proof checker. Standard library only.

Reads one JSON object per line from a file or stdin, each with a `claim` and a `proof`, and checks that
the proof shows the claim has no integer solution. It shares no code with the TypeScript kernel.

    python3 verifier/check.py proofs.jsonl
"""
import json
import sys


def linear(e):
    return {x: int(c) for x, c in e["t"].items() if int(c)}, int(e["k"])


def opposite(e):
    """not (e <= 0)  is  1 - e <= 0  over the integers."""
    terms, k = e
    return {x: -c for x, c in terms.items()}, 1 - k


def same(a, b):
    return a[0] == b[0] and a[1] == b[1]


def truth(f, assumed):
    """True, False or None (not decided by the assumptions)."""
    if isinstance(f, bool):
        return f
    if "le" in f:
        e = linear(f["le"])
        if any(same(e, a) for a in assumed):
            return True
        if any(same(opposite(e), a) for a in assumed):
            return False
        return None
    if "and" in f:
        parts = [truth(x, assumed) for x in f["and"]]
        return False if False in parts else None if None in parts else True
    parts = [truth(x, assumed) for x in f["or"]]
    return True if True in parts else None if None in parts else False


def refutes(claim, proof, assumed=()):
    if proof == "bool":
        return truth(claim, assumed) is False
    if "split" in proof:
        e = linear(proof["split"])
        return refutes(claim, proof["yes"], assumed + (e,)) and refutes(claim, proof["no"], assumed + (opposite(e),))
    terms, constant = {}, 0
    for index, times in proof["add"]:
        times = int(times)
        if times <= 0 or not 0 <= index < len(assumed):
            return False
        part, k = assumed[index]
        constant += times * k
        for x, c in part.items():
            terms[x] = terms.get(x, 0) + times * c
    return constant > 0 and not any(terms.values())


def main():
    source = open(sys.argv[1], encoding="utf-8") if len(sys.argv) > 1 else sys.stdin
    good = bad = 0
    for number, line in enumerate(source, 1):
        item = json.loads(line)
        if refutes(item["claim"], item["proof"]):
            good += 1
        else:
            bad += 1
            print(f"line {number}: not a proof", file=sys.stderr)
    print(f"{good} proofs hold, {bad} do not")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
