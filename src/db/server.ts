import type { Pool, PoolClient } from 'pg';
import { Retry, type Database, type Row, type Session } from './database.ts';

const LOST_RACE = new Set(['40001', '40P01']); // serialization failure, deadlock

/** A PostgreSQL server, through a pool of connections. */
export function fromPool(pool: Pool): Database {
  const session = (c: Pool | PoolClient): Session => ({ query: async (sql, params) => (await c.query<Row>(sql, params)).rows });
  return {
    ...session(pool),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        const result = await work(session(client));
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw LOST_RACE.has((e as { code?: string }).code ?? '') ? new Retry() : e;
      } finally {
        client.release();
      }
    },
  };
}
