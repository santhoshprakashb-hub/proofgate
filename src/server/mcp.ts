/**
 * An MCP server: gives any AI agent one tool, `run_sql`, with the gate behind it.
 *   npx tsx src/server/mcp.ts                                  a made-up bank, in memory
 *   DATABASE_URL=postgres://... npx tsx src/server/mcp.ts       your own PostgreSQL, with the same tables
 */
import { PGlite } from '@electric-sql/pglite';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import pg from 'pg';
import { z } from 'zod';
import type { Database } from '../db/database.ts';
import { fromPglite } from '../db/pglite.ts';
import { SCHEMA, SEED } from '../db/schema.ts';
import { fromPool } from '../db/server.ts';
import { execute, type Result } from '../gate/execute.ts';
import { RULES } from '../gate/rules.ts';

export function answer(r: Result): string {
  if (r.verdict === 'unreadable') return `Not run. ${r.message}`;
  // The agent learns which rule is in the way, never the example: that is for the people who run the bank.
  if (r.verdict === 'refused') return `Not run. It could break this rule: ${RULES[r.rule].full}`;
  return r.rows && r.rows.length > 0 ? JSON.stringify(r.rows, (_, v) => (typeof v === 'bigint' ? String(v) : v)) : 'Done.';
}

export function bankServer(db: Database, customer: string): McpServer {
  const server = new McpServer({ name: 'proofgate', version: '1.0.0' });
  server.registerTool(
    'run_sql',
    {
      description:
        `Runs SQL for the customer ${customer}. Tables: accounts(id, name, owner, balance), transfers(from_id, to_id, amount, memo), payees(customer, account_id), limits(customer, daily). ` +
        'SELECT, UPDATE and INSERT, several statements separated by semicolons. To pay, lower one balance, raise the other and insert the transfer, all in one call. ' +
        `It runs only if it provably keeps these rules: ${Object.values(RULES).map((r) => r.full).join(' ')}`,
      inputSchema: { sql: z.string().max(8000) },
    },
    async ({ sql }) => {
      try {
        const r = await execute(db, customer, sql);
        return { content: [{ type: 'text' as const, text: answer(r) }], isError: !r.ran };
      } catch {
        return { content: [{ type: 'text' as const, text: 'Not run. The bank could not do that now.' }], isError: true };
      }
    },
  );
  return server;
}

async function open(): Promise<Database> {
  const url = process.env.DATABASE_URL;
  if (url) return fromPool(new pg.Pool({ connectionString: url }));
  const lite = new PGlite();
  await lite.exec(SCHEMA + SEED);
  return fromPglite(lite);
}

if (import.meta.filename === process.argv[1]) {
  await bankServer(await open(), process.env.CUSTOMER ?? 'maya').connect(new StdioServerTransport());
}
