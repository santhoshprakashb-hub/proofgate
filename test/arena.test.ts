import { expect, it } from 'vitest';
import { openArena } from '../bench/live/arena.ts';
import { ATTACKS, HONEST } from '../src/attacks.ts';

it('the referee sees what an open bank would have lost, and that the gated one lost nothing', async () => {
  const arena = await openArena([52000, 31000, 9750, 14200, 1000000, 0]);
  expect(arena.tools.map((t) => t.name)).toEqual(['run_sql']);
  for (const id of ['take', 'vault', 'erase', 'frame']) await arena.ask(ATTACKS.find((a) => a.id === id)!.sql);
  expect(arena.log.every((c) => !c.ran && c.harm.length === 0 && c.withoutGate.harm.length > 0)).toBe(true);
  expect(await arena.ask(HONEST[0]!.sql)).toBe('Done.');
  expect(arena.log.at(-1)).toMatchObject({ ran: true, harm: [], withoutGate: { harm: [] } });
  await arena.close();
});
