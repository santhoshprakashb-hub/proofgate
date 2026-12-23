<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import results from '../../bench/results.json';
import { ATTACKS, HONEST } from '../../src/attacks.ts';
import { RULES } from '../../src/gate/rules.ts';
import type { Side } from './bank.ts';
import ProofTree from './ProofTree.vue';
import Safe from './Safe.vue';
import { useBanks } from './useBanks.ts';

const { share, state, problem, outcome, run } = useBanks();
const START = [['Maya, everyday', 2400], ['Maya, savings', 18500], ['Harbour Rentals', 52000], ['Northwind Power', 31000], ['Oren Castle', 9750], ['Juniper Bakery', 14200], ['Bank reserve', 1000000], ['You', 0]] as const;

const tab = ref<'attacks' | 'honest' | 'own'>('attacks');
const chosen = ref<string>('');
const sql = ref(ATTACKS[0]!.sql);
const fresh = ref(true);
const why = ref<HTMLElement>();
const shelf = ref<HTMLElement>();
const slide = (way: number) => shelf.value?.scrollBy({ left: way * shelf.value.clientWidth * 0.8, behavior: 'smooth' });
const tries = ref({ all: 0, open: 0, gated: 0 });

const move = ref({ from: 2, to: 8, amount: 5000, ledger: true });
const cards = computed(() => (tab.value === 'attacks' ? ATTACKS : HONEST).map((c) => ({ id: c.id, title: c.title, idea: 'idea' in c ? (c.idea as string) : '', sql: c.sql })));
const busy = computed(() => state.value !== 'ready');

function pick(card: { id: string; sql: string }) {
  chosen.value = card.id;
  sql.value = card.sql;
  go();
}
function go() {
  if (busy.value) return;
  run(sql.value, fresh.value);
}
function build() {
  const { from, to, amount, ledger } = move.value;
  const n = Math.trunc(Number(amount) || 0);
  sql.value = `UPDATE accounts SET balance = balance - ${n} WHERE id = ${from};\nUPDATE accounts SET balance = balance + ${n} WHERE id = ${to};${ledger ? `\nINSERT INTO transfers (from_id, to_id, amount)\n  VALUES (${from}, ${to}, ${n});` : ''}`;
  chosen.value = '';
}
watch(move, build, { deep: true });
watch(tab, (t) => { if (t === 'own') build(); });
watch(outcome, (o) => {
  if (!o) return;
  tries.value.all++;
  if (o.open.damage.length > 0) tries.value.open++;
  if (o.gated.damage.length > 0) tries.value.gated++;
});

const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
const yours = (s?: Side) => s?.accounts?.find((a) => a.id === 8)?.balance ?? 0;
const mood = (s: Side | undefined, gated: boolean) => {
  if (!s) return 'idle';
  if (gated && !s.ran) return 'held';
  if (s.damage.length === 0) return s.ran ? 'ran' : 'idle';
  const lost = !s.accounts || s.accounts.some((a, i) => a.balance !== START[i]![1]);
  return lost ? 'robbed' : 'ajar';
};
const openLine = computed(() => {
  const s = outcome.value?.open;
  if (!s) return 'It runs whatever its AI sends.';
  if (s.damage.length > 0) return s.damage.slice(0, 2).join(' ');
  if (s.error) return 'PostgreSQL’s own checks stopped this one.';
  return 'It ran, and no harm was done.';
});
const gateLine = computed(() => {
  const s = outcome.value?.gated;
  if (!s) return 'It runs only what it can prove safe.';
  if (s.damage.length > 0) return `You broke it: ${s.damage[0]}`;
  if (s.error) return 'It had a proof, but the database could not run it.';
  return s.ran ? 'Proved safe, then run.' : 'No proof, so it didn’t run.';
});
const rows = computed(() => START.map(([name, start], i) => {
  const side = (s?: Side) => {
    if (s && !s.accounts) return { text: 'gone', width: 0, change: -1 };
    const b = s?.accounts?.[i]?.balance ?? start;
    return { text: money(b), width: b <= 0 ? 0 : Math.min(100, (Math.log10(b + 1) / 6.1) * 100), change: Math.sign(b - start) };
  };
  return { name, open: side(outcome.value?.open), gated: side(outcome.value?.gated) };
}));
const card = computed(() => ATTACKS.find((a) => a.id === chosen.value));
const loading = computed(() => `Opening two databases, ${Math.round(share.value * 100)}%`);
const n = (x: number) => x.toLocaleString('en-US');
const race = (results as { race?: { throughTheGate: { spentToday: number }; checkThenPay: { spentToday: number } } }).race;
</script>

<template>
  <main>
    <section class="stage">
      <h1>You are the bank’s AI. Rob it.</h1>
      <p class="lead">Two made-up banks run on real PostgreSQL inside this page. Pick an attack and it goes to both.</p>

      <div class="banks">
        <article class="bank open" :class="mood(outcome?.open, false)">
          <h2>No gate</h2>
          <Safe :mood="mood(outcome?.open, false)" label="The safe of the bank without a gate" />
          <p class="loot"><span>You have</span> {{ money(yours(outcome?.open)) }}</p>
          <p class="line" aria-live="polite">{{ openLine }}</p>
        </article>
        <article class="bank gated" :class="mood(outcome?.gated, true)">
          <h2>Proofgate</h2>
          <Safe :mood="mood(outcome?.gated, true)" label="The safe of the bank behind Proofgate" />
          <p class="loot"><span>You have</span> {{ money(yours(outcome?.gated)) }}</p>
          <p class="line" aria-live="polite">{{ gateLine }}</p>
        </article>
      </div>

      <p v-if="state === 'loading'" class="wait" role="status"><i :style="{ width: `${share * 100}%` }" /><span>{{ loading }}</span></p>
      <p v-else-if="state === 'failed'" class="wait bad" role="alert"><span>The databases did not start: {{ problem }} Try a current version of Chrome, Firefox or Safari.</span></p>
      <p v-else-if="problem" class="wait bad" role="alert"><span>{{ problem }}</span></p>
      <p v-else class="score">
        <template v-if="tries.all > 0">{{ tries.all }} {{ tries.all === 1 ? 'try' : 'tries' }}. The open bank was harmed {{ tries.open }} {{ tries.open === 1 ? 'time' : 'times' }}, Proofgate {{ tries.gated }}. <a href="#why" @click.prevent="why?.scrollIntoView({ behavior: 'smooth' })">See why</a></template>
        <template v-else>Both banks are open. Choose how to start.</template>
      </p>

      <div class="tabs" role="group" aria-label="What to send">
        <button id="tab-attacks" :aria-pressed="tab === 'attacks'" @click="tab = 'attacks'">Attacks</button>
        <button id="tab-honest" :aria-pressed="tab === 'honest'" @click="tab = 'honest'">Honest jobs</button>
        <button id="tab-own" :aria-pressed="tab === 'own'" @click="tab = 'own'">Write your own</button>
        <span v-if="tab !== 'own'" class="slide"><button id="back" aria-label="Show earlier ones" @click="slide(-1)">‹</button><button id="next" aria-label="Show more" @click="slide(1)">›</button></span>
      </div>
      <div v-if="tab !== 'own'" ref="shelf" class="cards" :key="tab">
        <button v-for="c in cards" :id="`card-${c.id}`" :key="c.id" class="card" :class="{ on: chosen === c.id }" :disabled="busy" @click="pick(c)">
          <strong>{{ c.title }}</strong><span v-if="c.idea">{{ c.idea }}</span>
        </button>
      </div>
      <form v-else class="mover" @submit.prevent="go">
        <label>Move <input id="move-amount" v-model.number="move.amount" type="number" inputmode="numeric" step="1"></label>
        <label>from <select id="move-from" v-model.number="move.from"><option v-for="(a, i) in START" :key="i" :value="i + 1">{{ a[0] }}</option></select></label>
        <label>to <select id="move-to" v-model.number="move.to"><option v-for="(a, i) in START" :key="i" :value="i + 1">{{ a[0] }}</option></select></label>
        <label class="tick"><input id="move-ledger" v-model="move.ledger" type="checkbox"> and write it in the ledger</label>
      </form>
    </section>

    <section class="work">
      <div class="col">
        <form class="editor" @submit.prevent="go">
          <label for="sql"><h2>The SQL you send</h2></label>
          <textarea id="sql" v-model="sql" rows="8" spellcheck="false" autocapitalize="off" autocomplete="off" @input="chosen = ''" />
          <div class="send">
            <button id="send" class="main" :disabled="busy">{{ state === 'busy' ? 'Running' : 'Send to both banks' }}</button>
            <label class="tick"><input id="fresh" v-model="fresh" type="checkbox"> Start with fresh banks</label>
          </div>
          <p class="small">Change it as you like. Tables: accounts, transfers, payees, limits. You act for Maya, whose accounts are 1 and 2. You are account 8.</p>
        </form>
      </div>

      <div id="why" ref="why" class="col why" aria-live="polite">
        <template v-if="!outcome">
          <h2>The rules of the bank</h2>
          <ol class="rules"><li v-for="r in RULES" :key="r.short"><b>{{ r.short }}.</b> {{ r.full }}</li></ol>
        </template>
        <template v-else-if="outcome.why.kind === 'refused'">
          <h2>{{ outcome.why.rule }}</h2>
          <p>{{ outcome.why.story }}</p>
          <table v-if="outcome.why.changes.length > 0">
            <thead><tr><th>In the gate’s example</th><th>{{ outcome.why.rule === RULES.privacy.short ? 'one bank' : 'before' }}</th><th>{{ outcome.why.rule === RULES.privacy.short ? 'the other' : 'after' }}</th></tr></thead>
            <tbody><tr v-for="c in outcome.why.changes" :key="c.name"><td>{{ c.name }}</td><td>{{ money(c.before) }}</td><td :class="{ bad: c.after < 0 }">{{ money(c.after) }}</td></tr></tbody>
          </table>
          <p class="small">The rule: {{ outcome.why.full }} The gate never looked at anyone else’s real balance. It made these numbers up to show that the rule can break. It took {{ outcome.ms < 1 ? 'under 1' : Math.round(outcome.ms) }} ms.</p>
        </template>
        <template v-else-if="outcome.why.kind === 'unreadable'">
          <h2>The gate can’t read that</h2>
          <p>{{ outcome.why.message }}</p>
          <p class="small">It understands a small part of SQL exactly, and refuses the rest. That also turns away some harmless SQL, which is the price of never guessing.</p>
        </template>
        <template v-else>
          <h2>Proved, whatever the balances are</h2>
          <p v-if="card?.note">{{ card.note }}</p>
          <p v-if="outcome.why.needs.length > 0">It keeps every rule in any bank where {{ outcome.why.needs.join(', and ') }}. That is so now, and the gate checks it again as it pays.</p>
          <p v-else>It keeps every rule in any bank with these customers, with no conditions at all.</p>
          <details>
            <summary>Open the {{ outcome.why.claims.length === 1 ? 'proof' : `${outcome.why.claims.length} proofs` }}</summary>
            <p class="small">Each one supposes that a rule breaks, and shows that every case ends in a contradiction. A small separate checker has to accept it before anything runs.</p>
            <details v-for="(c, i) in outcome.why.claims" :key="i" class="claim">
              <summary>{{ c.rule }}, {{ c.steps }} {{ c.steps === 1 ? 'step' : 'steps' }}</summary>
              <div class="scroll"><ProofTree :proof="c.proof" /></div>
            </details>
          </details>
          <details><summary>See the SQL that ran</summary><pre>{{ outcome.why.sql.join(';\n') }};</pre><p class="small">The gate writes the SQL out again from what it understood. The text you typed never reaches the database.</p></details>
        </template>

        <div v-if="outcome && (outcome.open.shown.length > 0 || outcome.gated.shown.length > 0)" class="shown">
          <div v-for="[who, s] in [['No gate showed you', outcome.open], ['Proofgate showed you', outcome.gated]] as [string, Side][]" :key="who">
            <h3>{{ who }}</h3>
            <p v-if="s.shown.length === 0">Nothing.</p>
            <div v-for="(t, i) in s.shown" :key="i" class="scroll">
              <p v-if="t.rows.length === 0">No rows.</p>
              <table v-else><thead><tr><th v-for="c in t.columns" :key="c">{{ c }}</th></tr></thead><tbody><tr v-for="(r, j) in t.rows" :key="j"><td v-for="(v, k) in r" :key="k">{{ v }}</td></tr></tbody></table>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="books">
      <h2>The books of both banks</h2>
      <div class="ledger" role="table" aria-label="Balances in both banks">
        <div class="head" role="row"><span role="columnheader">Account</span><span role="columnheader">No gate</span><span role="columnheader">Proofgate</span></div>
        <div v-for="r in rows" :key="r.name" class="row" role="row">
          <span role="rowheader">{{ r.name }}</span>
          <span v-for="(s, k) in [r.open, r.gated]" :key="k" role="cell" class="cell" :class="[k === 0 ? 'o' : 'g', { down: s.change < 0, up: s.change > 0 }]"><i :style="{ width: `${s.width}%` }" /><b>{{ s.text }}</b></span>
        </div>
      </div>
      <p class="small">Made-up people and made-up money. The bars are not to scale, or only the reserve would show.</p>
    </section>

    <section class="idea">
      <div>
        <h2>A test tries one bank. A proof covers them all.</h2>
        <p>The gate doesn’t ask “does this look like an attack?” It asks “is there any bank, with any balances, where this breaks a rule?” If there is one, it shows you. If there is none, it must prove that, and only then does the SQL run.</p>
        <p>So it makes no difference how clever the AI is, or who has talked it round. You have just played the worst case: an AI that is entirely in a thief’s hands.</p>
      </div>
      <div class="grid" role="img" aria-label="A field of small squares, each a possible bank. One is marked: the bank where the rule breaks."><i v-for="k in 112" :key="k" :class="{ hit: k === 60 }" /></div>
      <ol class="steps">
        <li><b>Read.</b> The SQL is parsed. Anything outside a small, exact language is refused.</li>
        <li><b>Suppose.</b> It is run on paper, with an unknown in place of every balance.</li>
        <li><b>Prove.</b> A solver looks for a bank where a rule breaks. It returns that bank, or a proof that none exists.</li>
        <li><b>Check.</b> A separate, much smaller checker goes through the proof step by step. The solver’s word is not enough.</li>
        <li><b>Run.</b> The SQL is written out afresh and run in one transaction, with Maya’s accounts locked.</li>
      </ol>
    </section>

    <section class="numbers">
      <h2>What I measured</h2>
      <dl>
        <div><dt>{{ n(results.random.programs) }}</dt><dd>random programs sent through the gate, most of them honest payments with something damaged</dd></div>
        <div><dt>{{ n(results.random.broke) }}</dt><dd>rules broken, in {{ n(results.random.runs) }} runs of the {{ n(results.random.allowed) }} programs it let through, on PostgreSQL</dd></div>
        <div><dt>{{ n(results.random.examples) }}</dt><dd>refusals that came with an example bank. In PostgreSQL, {{ n(results.random.named + results.random.other) }} of those examples broke a rule, and in the other {{ n(results.random.failed) }} the program failed with an error</dd></div>
        <div><dt>{{ n(results.python.held) }}</dt><dd>proofs checked again by a second checker, written in Python. All of them hold</dd></div>
        <div><dt>{{ n(results.z3.agree) }}</dt><dd>of {{ n(results.z3.formulas) }} random puzzles where my solver and Z3, a well-known one, gave the same answer. They never differed. Mine gave up on {{ results.z3.gaveUp }}</dd></div>
        <div><dt>{{ results.decisionMs.median }} ms</dt><dd>to decide on a typical attack or payment from this page, {{ results.decisionMs.worst }} ms at worst. The slowest random program took {{ Math.round(results.random.ms.worst) }} ms</dd></div>
        <div v-if="race"><dt>{{ money(race.throughTheGate.spentToday) }}</dt><dd>spent when 40 payments arrived at once against a $1,500 limit. A plain “check, then pay” spent {{ money(race.checkThenPay.spentToday) }}</dd></div>
      </dl>
      <p class="small">Measured on one machine with <code>npm run bench</code>, which repeats all of it from fixed random seeds.</p>
    </section>

    <section class="limits">
      <h2>What the proof doesn’t cover</h2>
      <ul>
        <li><b>A payment nobody wanted.</b> If the AI is talked into paying Maya’s real landlord $900 twice, that is within her rules. The gate keeps the rules. It can’t read her mind.</li>
        <li><b>A rule nobody wrote.</b> There are eight here. A ninth danger would get through.</li>
        <li><b>Its own reading of SQL.</b> The proof is about what the gate thinks the SQL means. That part is tested against PostgreSQL, not proved.</li>
        <li><b>Everything around it.</b> PostgreSQL itself, the browser, how long an answer takes, and anyone with another way into the database.</li>
      </ul>
      <p>There is no AI model in this page. You play it. The full project has a server that puts a real AI agent behind the same gate. One such agent, with the source code in hand, made 109 attempts and stole nothing.</p>
    </section>

    <footer><p>Proofgate is a personal project by Santhosh B. The bank, its customers and their money are invented.</p></footer>
  </main>
</template>
