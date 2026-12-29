/**
 * Test-only server entry: the real Hono app on an in-process PostgreSQL
 * (PGlite), seeded from the production PostgreSQL schema and dataset.
 * Used by `npm run test:api:postgres`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createPostgresClientFromPool } from '../database/postgres.js';
import { POSTGRES_SCHEMA_VERSION } from '../database/migrate.js';
import { populateDatabase, type Gap } from '../database/seed.js';
import { startNodeServer } from '../server.js';
import { createPglitePool } from './support/pglite-pool.js';

// Selects the PostgreSQL code paths; the host is never contacted.
process.env.DATABASE_URL = 'postgres://pglite.invalid/test';

const pool = createPglitePool();
await pool.exec(fs.readFileSync(path.resolve('database/schema.postgres.sql'), 'utf8'));
const client = createPostgresClientFromPool(pool);
const transaction = await client.transaction('write');
try {
  await populateDatabase(transaction, [] as Gap[], POSTGRES_SCHEMA_VERSION);
  await transaction.commit();
} finally {
  transaction.close();
}
await startNodeServer({ client });
