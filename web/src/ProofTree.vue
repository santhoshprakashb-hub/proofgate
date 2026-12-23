<script setup lang="ts">
import { computed } from 'vue';
import type { Json } from '../../src/kernel/receipt.ts';

type L = { k: string; t: Record<string, string> };
type P = 'bool' | { split: L; yes: P; no: P } | { add: [number, string][] };
const props = defineProps<{ proof: Json; assumed?: string[]; depth?: number }>();
const node = computed(() => props.proof as unknown as P);
const above = computed(() => props.assumed ?? []);

const NAMES: Record<string, string> = { b1: 'everyday', b2: 'savings', b3: 'harbour', b4: 'northwind', b5: 'oren', b6: 'juniper', b7: 'reserve', b8: 'you', spent: 'spent today' };
const name = (x: string) => NAMES[x] ?? (x.startsWith('c') ? `${NAMES[`b${x.slice(1)}`] ?? x} (second bank)` : x.startsWith('t.') ? `row’s ${x.slice(2).replace('_id', '')}` : x);

/** c1*x1 + ... + k <= 0, with the positive terms on the left and the rest on the right. */
function words(e: L): string {
  const side = (sign: bigint) => {
    const parts = Object.entries(e.t).filter(([, c]) => BigInt(c) * sign > 0n).map(([x, c]) => { const n = BigInt(c) * sign; return n === 1n ? name(x) : `${n} × ${name(x)}`; });
    const k = BigInt(e.k) * sign;
    if (k > 0n) parts.push(String(k));
    return parts.length > 0 ? parts.join(' + ') : '0';
  };
  return `${side(1n)} ≤ ${side(-1n)}`;
}
const opposite = (e: L): L => ({ k: String(1n - BigInt(e.k)), t: Object.fromEntries(Object.entries(e.t).map(([x, c]) => [x, String(-BigInt(c))])) });
</script>

<template>
  <span v-if="node === 'bool'" class="shut">The claim is already false here.</span>
  <span v-else-if="'add' in node" class="shut">Impossible: add up {{ node.add.map(([i, n]) => (n === '1' ? '' : `${n} times `) + `“${above[i]}”`).join(' and ') }}, and you get a positive number ≤ 0.</span>
  <ul v-else class="tree">
    <li><b>If {{ words(node.split) }}</b> <ProofTree :proof="node.yes as never" :assumed="[...above, words(node.split)]" /></li>
    <li><b>If {{ words(opposite(node.split)) }}</b> <ProofTree :proof="node.no as never" :assumed="[...above, words(opposite(node.split))]" /></li>
  </ul>
</template>
