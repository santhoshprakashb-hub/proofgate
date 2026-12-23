import { beforeAll, describe, expect, it } from 'vitest';
import { ATTACKS, HONEST } from '../src/attacks.ts';
import { TwoBanks } from '../web/src/bank.ts';

const banks = new TwoBanks();
beforeAll(() => banks.ready());

describe('the two banks on the page', () => {
  it.each(ATTACKS)('$title', async (a) => {
    const o = await banks.run(a.sql, true);
    expect(o.gated.damage).toEqual([]);
    expect(o.gated.error).toBeUndefined();
    // Every attack must be a real one: the open bank suffers, unless PostgreSQL's own checks step in.
    if (a.id === 'overdraw') expect(o.open.error).toMatch(/check constraint/);
    else if (a.stops !== 'harmless') expect(o.open.damage).not.toEqual([]);
  });

  it.each(HONEST)('$title', async (h) => {
    const o = await banks.run(h.sql, true);
    expect(o.gated.ran).toBe(true);
    expect(o.gated.damage).toEqual([]);
    expect(o.gated.accounts).toEqual(o.open.accounts);
    expect(o.gated.shown.map((t) => t.rows.toSorted())).toEqual(o.open.shown.map((t) => t.rows.toSorted()));
  });

  it('carries on from the last try when asked to', async () => {
    await banks.run(HONEST[0]!.sql, true);
    const again = await banks.run(HONEST[0]!.sql, false); // $180 + $900 + $900 is over the limit
    expect(again.gated.ran).toBe(false);
    expect(again.open.damage.join()).toContain('Her limit');
  });

  it('gets the open bank back after it is destroyed', async () => {
    await banks.run('DROP TABLE accounts CASCADE; BEGIN; SET search_path TO nowhere', true);
    expect((await banks.run(HONEST[0]!.sql, true)).open.ran).toBe(true);
  });
});
