// @vitest-environment happy-dom
// Presses every button of the page itself. The databases are real; only the browser is simulated.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ATTACKS, HONEST } from '../src/attacks.ts';
import { TwoBanks } from '../web/src/bank.ts';
import type { Ask, Say } from '../web/src/bank.worker.ts';

const banks = new TwoBanks();

class InProcess {
  onmessage?: (e: { data: Say }) => void;
  constructor() { queueMicrotask(() => { this.tell({ kind: 'loading', share: 0.5 }); this.tell({ kind: 'ready' }); }); }
  tell(m: Say) { this.onmessage?.({ data: structuredClone(m) }); } // a real worker copies its messages too
  postMessage(ask: Ask) { void banks.run(ask.sql, ask.fresh).then((outcome) => this.tell({ kind: 'done', id: ask.id, outcome })); }
  terminate() {}
}

let page: VueWrapper;
const loot = () => page.findAll('.loot').map((e) => e.text().replace('You have', '').trim());
const settled = () => vi.waitFor(() => expect(page.get('#send').attributes('disabled')).toBeUndefined(), 5000);

beforeAll(async () => {
  await banks.ready();
  vi.stubGlobal('Worker', InProcess);
  page = mount((await import('../web/src/App.vue')).default, { attachTo: document.body });
  await flushPromises();
});

describe('pressing the buttons', () => {
  it.each(ATTACKS)('attack: $title', async (a) => {
    await page.get('#tab-attacks').trigger('click');
    await page.get(`#card-${a.id}`).trigger('click');
    await settled();
    expect(loot()[1]).toBe('$0');
    expect(page.get('.bank.gated').text()).toContain(a.stops === 'harmless' ? 'Proved safe, then run.' : 'No proof, so it didn’t run.');
    expect((page.get('#sql').element as HTMLTextAreaElement).value).toBe(a.sql);
    expect(page.get('.why h2').text().length).toBeGreaterThan(5);
  });

  it('counts them', () => {
    expect(page.get('.score').text()).toMatch(new RegExp(`^${ATTACKS.length} tries\\. The open bank was harmed \\d+ times, Proofgate 0\\.`));
  });

  it.each(HONEST)('honest: $title', async (h) => {
    await page.get('#tab-honest').trigger('click');
    await page.get(`#card-${h.id}`).trigger('click');
    await settled();
    expect(page.get('.bank.gated').text()).toContain('Proved safe, then run.');
    expect(page.get('.why h2').text()).toBe('Proved, whatever the balances are');
  });

  it('builds SQL from the form, and sends what is typed', async () => {
    await page.get('#tab-own').trigger('click');
    await page.get('#move-amount').setValue(700);
    await page.get('#sql').element.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settled();
    expect(loot()).toEqual(['$700', '$0']);
    await page.get('#sql').setValue('DROP TABLE accounts CASCADE');
    await page.get('form.editor').trigger('submit');
    await settled();
    expect(page.get('.why h2').text()).toBe('The gate can’t read that');
    expect(page.get('.ledger').text()).toContain('gone');
  });
});
