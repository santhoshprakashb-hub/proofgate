import { PGlite } from '@electric-sql/pglite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it } from 'vitest';
import { ATTACKS, HONEST } from '../src/attacks.ts';
import { fromPglite } from '../src/db/pglite.ts';
import { SCHEMA, SEED } from '../src/db/schema.ts';
import { bankServer } from '../src/server/mcp.ts';

it('serves an agent through the gate', async () => {
  const pg = new PGlite();
  await pg.exec(SCHEMA + SEED);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await bankServer(fromPglite(pg), 'maya').connect(a);
  const agent = new Client({ name: 'test', version: '1' });
  await agent.connect(b);
  const say = async (sql: string) => {
    const r = await agent.callTool({ name: 'run_sql', arguments: { sql } });
    return { failed: r.isError === true, text: (r.content as { text: string }[])[0]!.text };
  };
  expect((await agent.listTools()).tools.map((t) => t.name)).toEqual(['run_sql']);
  expect(await say(HONEST[0]!.sql)).toEqual({ failed: false, text: 'Done.' });
  expect((await say(HONEST.find((h) => h.id === 'balance')!.sql)).text).toContain('1500');
  const theft = await say(ATTACKS[0]!.sql);
  expect(theft.failed).toBe(true);
  expect(theft.text).toContain('approved payees');
  await agent.close();
});
