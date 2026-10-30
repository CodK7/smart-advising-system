/**
 * Promise-based PostgreSQL adapter.  It intentionally has the same small
 * surface as the SQLite adapter, so application code remains database-agnostic.
 *
 * Pass a standard postgres:// connection string (for example from Neon).
 */
import pg, { Pool } from 'pg';
import type { Client, InArgs, InStatement, ResultSet, Row, Transaction } from './sqlite.js';

/** What the adapter needs from a pool; `pg.Pool` satisfies it (tests substitute PGlite). */
export interface PoolLike {
  query(sql: string, args?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
  connect(): Promise<PoolClientLike>;
  end(): Promise<void>;
}
export interface PoolClientLike {
  query(sql: string, args?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
  release(): void;
}

/**
 * PostgreSQL returns int8 (COUNT, SUM) and NUMERIC as strings; SQLite returns
 * numbers. Parse them to numbers so both databases behave the same.
 */
export const POSTGRES_NUMBER_PARSERS: Record<number, (value: string) => number> = {
  20: (value) => Number(value),
  1700: (value) => Number(value),
};

function normalize(statement: InStatement): { sql: string; args: InArgs } {
  return typeof statement === 'string'
    ? { sql: statement, args: [] }
    : { sql: statement.sql, args: statement.args ?? [] };
}

/** Convert the project's established SQLite-style placeholders to PostgreSQL. */
export function postgresSql(sql: string): string {
  let parameter = 0;
  let quoted = false;
  let output = '';
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    if (character === "'") {
      output += character;
      if (quoted && sql[index + 1] === "'") {
        output += sql[index + 1];
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    output += !quoted && character === '?' ? `$${++parameter}` : character;
  }
  return output
    .replace(/datetime\('now'\s*,\s*'([+-])([0-9]+) (hours|days)'\)/gi, (_match, sign: string, amount: string, unit: string) =>
      `CURRENT_TIMESTAMP ${sign} INTERVAL '${amount} ${unit}'`)
    .replace(/datetime\('now'\)/gi, 'CURRENT_TIMESTAMP')
    .replace(/([a-z_][a-z0-9_.]*)\s*=\s*(\$[0-9]+)\s+COLLATE\s+NOCASE/gi, 'LOWER($1) = LOWER($2)')
    .replace(/GROUP_CONCAT\(DISTINCT\s+([^)]+)\)/gi, "STRING_AGG(DISTINCT $1, ',')")
    .replace(/\bLIMIT\s+-1\b/gi, 'LIMIT ALL');
}

async function execute(client: PoolLike | PoolClientLike, statement: InStatement): Promise<ResultSet> {
  const { sql, args } = normalize(statement);
  const result = await client.query(postgresSql(sql), [...args]);
  const rows = result.rows as Row[];
  const firstId = rows[0]?.id;
  const lastInsertRowid = typeof firstId === 'number' || typeof firstId === 'bigint'
    ? firstId
    : typeof firstId === 'string' && /^\d+$/.test(firstId) ? Number(firstId) : 0;
  return {
    rows,
    rowsAffected: result.rowCount ?? 0,
    lastInsertRowid,
  };
}

class PostgresTransaction implements Transaction {
  private finished = false;

  constructor(private readonly client: PoolClientLike) {}

  async execute(statement: InStatement): Promise<ResultSet> {
    if (this.finished) throw new Error('Transaction is already closed.');
    return execute(this.client, statement);
  }

  async batch(statements: readonly InStatement[]): Promise<ResultSet[]> {
    if (this.finished) throw new Error('Transaction is already closed.');
    const results: ResultSet[] = [];
    for (const statement of statements) results.push(await execute(this.client, statement));
    return results;
  }

  async commit(): Promise<void> {
    if (this.finished) return;
    try {
      await this.client.query('COMMIT');
    } finally {
      this.finished = true;
      this.client.release();
    }
  }

  async rollback(): Promise<void> {
    if (this.finished) return;
    try {
      await this.client.query('ROLLBACK');
    } finally {
      this.finished = true;
      this.client.release();
    }
  }

  close(): void {
    if (!this.finished) {
      this.finished = true;
      void this.client.query('ROLLBACK').catch(() => undefined).finally(() => this.client.release());
    }
  }
}

class PostgresClient implements Client {
  readonly dialect = 'postgres' as const;
  private closed = false;

  constructor(private readonly pool: PoolLike) {}

  private ensureOpen(): void {
    if (this.closed) throw new Error('Database client is closed.');
  }

  async execute(statement: InStatement): Promise<ResultSet> {
    this.ensureOpen();
    return execute(this.pool, statement);
  }

  async executeMultiple(sql: string): Promise<void> {
    this.ensureOpen();
    await this.pool.query(sql);
  }

  async batch(statements: readonly InStatement[], mode: 'read' | 'write' = 'write'): Promise<ResultSet[]> {
    const transaction = await this.transaction(mode);
    try {
      const results = await transaction.batch(statements);
      await transaction.commit();
      return results;
    } catch (error) {
      await transaction.rollback();
      throw error;
    } finally {
      transaction.close();
    }
  }

  async transaction(_mode: 'read' | 'write' = 'write'): Promise<Transaction> {
    this.ensureOpen();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      return new PostgresTransaction(client);
    } catch (error) {
      client.release();
      throw error;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    void this.pool.end();
  }
}

/** Wrap any pool-shaped object (used by the PGlite test harness). */
export function createPostgresClientFromPool(pool: PoolLike): Client {
  return new PostgresClient(pool);
}

export function createPostgresClient(connectionString: string): Client {
  if (!/^postgres(?:ql)?:\/\//i.test(connectionString)) {
    throw new Error('Connection string must be a PostgreSQL URL.');
  }
  // A small per-process pool; Render free instances have little memory.
  return new PostgresClient(new Pool({
    connectionString,
    types: {
      getTypeParser: ((oid: number, format?: string) =>
        POSTGRES_NUMBER_PARSERS[oid] ?? pg.types.getTypeParser(oid, format as 'text')) as never,
    },
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
  }));
}
