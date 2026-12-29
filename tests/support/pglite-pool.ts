/**
 * A pg.Pool look-alike backed by PGlite (PostgreSQL compiled to WASM), so the
 * API suite can run against a real PostgreSQL engine without a server.
 *
 * PGlite is single-connection, so a checked-out "connection" (a transaction)
 * holds a lock and every other query waits for it, like a pool of one.
 */
import { PGlite } from '@electric-sql/pglite';
import { POSTGRES_NUMBER_PARSERS, type PoolClientLike, type PoolLike } from '../../database/postgres.js';

type QueryResult = { rows: unknown[]; rowCount: number | null };

export function createPglitePool(): PoolLike & { exec(sql: string): Promise<void> } {
  const database = new PGlite({ parsers: POSTGRES_NUMBER_PARSERS });
  let tail: Promise<void> = Promise.resolve();

  function acquire(): Promise<() => void> {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const ready = tail.then(() => release);
    tail = tail.then(() => held);
    return ready;
  }

  async function run(sql: string, args?: unknown[]): Promise<QueryResult> {
    // pg sends argument-less text as a simple query, which may hold several statements.
    if (args === undefined) {
      const results = await database.exec(sql);
      const last = results[results.length - 1];
      return { rows: last?.rows ?? [], rowCount: last?.affectedRows ?? 0 };
    }
    const result = await database.query(sql, args);
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
  }

  return {
    async query(sql, args) {
      const release = await acquire();
      try { return await run(sql, args); } finally { release(); }
    },
    async connect(): Promise<PoolClientLike> {
      const release = await acquire();
      let released = false;
      return {
        query: (sql, args) => run(sql, args),
        release: () => { if (!released) { released = true; release(); } },
      };
    },
    async exec(sql) {
      const release = await acquire();
      try { await database.exec(sql); } finally { release(); }
    },
    async end() { await database.close(); },
  };
}
