/** The little that the gate needs from a PostgreSQL connection. */
export type Row = Record<string, unknown>;
export interface Session {
  query(sql: string, params?: unknown[]): Promise<Row[]>;
}
export interface Database extends Session {
  /** Runs `work` in one REPEATABLE READ transaction. Throws `Retry` if a concurrent change got in the way. */
  transaction<T>(work: (s: Session) => Promise<T>): Promise<T>;
}
export class Retry extends Error {}
