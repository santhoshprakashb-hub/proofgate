import type { PGlite } from '@electric-sql/pglite';
import type { Database, Row, Session } from './database.ts';

/** PostgreSQL compiled to WebAssembly: one connection, in this process or in a browser tab. */
export function fromPglite(pg: Pick<PGlite, 'query' | 'transaction'>): Database {
  const session = (q: Pick<PGlite, 'query'>): Session => ({ query: async (sql, params) => (await q.query<Row>(sql, params)).rows });
  return {
    ...session(pg),
    transaction: (work) => pg.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      return work(session(tx as unknown as PGlite));
    }) as Promise<never>,
  };
}
