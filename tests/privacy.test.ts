// @vitest-environment node
/** Audit trail and AI privacy rules, run against SQLite and PostgreSQL (PGlite). */
import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type Client } from '../database/sqlite.js';
import { createPostgresClientFromPool } from '../database/postgres.js';
import { localDatabaseUrl } from '../database/path.js';
import { listAudit, writeAudit } from '../server/audit.js';
import { AI_DAILY_LIMIT, CHAT_RETENTION_DAYS, consumeAiQuota, hasAiConsent, purgeExpiredAiData, setAiConsent } from '../server/privacy.js';
import { createPglitePool } from './support/pglite-pool.js';

const directory = mkdtempSync(path.join(tmpdir(), 'codk7-privacy-'));
const engines: Array<{ name: string; client: Client; close: () => void }> = [];

async function addUser(client: Client, id: string): Promise<void> {
  await client.execute({
    sql: `INSERT INTO users (id, name, email, department, role, password_hash)
          VALUES (?, 'Test User', ?, 'Testing', 'Student', 'x')`,
    args: [id, `${id.toLowerCase()}@example.test`],
  });
}

beforeAll(async () => {
  const sqlite = createClient({ url: localDatabaseUrl(path.join(directory, 'privacy.sqlite')) });
  await sqlite.executeMultiple(fs.readFileSync('database/schema.sql', 'utf8'));
  engines.push({ name: 'SQLite', client: sqlite, close: () => sqlite.close() });

  const pool = createPglitePool();
  await pool.exec(fs.readFileSync('database/schema.postgres.sql', 'utf8'));
  const postgres = createPostgresClientFromPool(pool);
  engines.push({ name: 'PostgreSQL', client: postgres, close: () => void pool.end() });

  for (const engine of engines) await addUser(engine.client, 'USER0001');
});

afterAll(() => {
  for (const engine of engines) engine.close();
  rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe.each(['SQLite', 'PostgreSQL'])('%s', (name) => {
  const db = () => engines.find((engine) => engine.name === name)!.client;

  it('allows exactly the daily AI limit, then refuses, and resets on the next day', async () => {
    const today = new Date('2026-03-10T12:00:00Z');
    for (let used = 0; used < AI_DAILY_LIMIT; used += 1) {
      expect(await consumeAiQuota(db(), 'USER0001', today)).toBe(true);
    }
    expect(await consumeAiQuota(db(), 'USER0001', today)).toBe(false);
    expect(await consumeAiQuota(db(), 'USER0001', new Date('2026-03-11T00:00:01Z'))).toBe(true);
  });

  it('records consent and deletes saved conversations when it is withdrawn', async () => {
    const audit = { actorId: 'USER0001', ip: '127.0.0.1' };
    expect(await hasAiConsent(db(), 'USER0001')).toBe(false);
    await setAiConsent(db(), 'USER0001', true, audit);
    expect(await hasAiConsent(db(), 'USER0001')).toBe(true);
    await db().execute({ sql: "INSERT INTO chat_messages (user_id, role, content) VALUES (?, 'user', 'hello')", args: ['USER0001'] });
    await setAiConsent(db(), 'USER0001', false, audit);
    expect(await hasAiConsent(db(), 'USER0001')).toBe(false);
    const left = await db().execute({ sql: 'SELECT COUNT(*) AS c FROM chat_messages WHERE user_id = ?', args: ['USER0001'] });
    expect(Number(left.rows[0].c)).toBe(0);
  });

  it(`deletes AI conversations older than ${CHAT_RETENTION_DAYS} days and keeps recent ones`, async () => {
    const insert = (age: string) => db().execute({
      sql: `INSERT INTO chat_messages (user_id, role, content, created_at)
            VALUES (?, 'user', ?, ${name === 'SQLite' ? `datetime('now', '${age}')` : `CURRENT_TIMESTAMP - INTERVAL '${age.slice(1)}'`})`,
      args: ['USER0001', `age ${age}`],
    });
    await insert(`-${CHAT_RETENTION_DAYS + 5} days`);
    await insert('-1 days');
    await purgeExpiredAiData(db());
    const rows = await db().execute({ sql: "SELECT content FROM chat_messages WHERE user_id = ? AND content LIKE 'age %'", args: ['USER0001'] });
    expect(rows.rows.map((row) => String(row.content))).toEqual(['age -1 days']);
  });

  it('writes audit rows that cannot be changed or removed', async () => {
    await writeAudit(db(), { actorId: 'USER0001', ip: '10.0.0.1' }, { action: 'test.event', targetId: 'USER0001', detail: { fields: ['major'] } });
    const page = await listAudit(db(), 50);
    expect(page.entries.some((entry) => entry.action === 'test.event' && entry.detail === '{"fields":["major"]}')).toBe(true);
    await expect(db().execute("UPDATE audit_log SET action = 'edited'")).rejects.toThrow(/append-only/);
    await expect(db().execute('DELETE FROM audit_log')).rejects.toThrow(/append-only/);
  });

  it('rolls back the change when its audit row cannot be written', async () => {
    const transaction = await db().transaction('write');
    try {
      await transaction.execute({ sql: 'UPDATE users SET department = ? WHERE id = ?', args: ['Changed', 'USER0001'] });
      await expect(writeAudit(transaction, { actorId: null, ip: null }, { action: '' })).rejects.toThrow();
      await transaction.rollback();
    } finally {
      transaction.close();
    }
    const row = await db().execute({ sql: 'SELECT department FROM users WHERE id = ?', args: ['USER0001'] });
    expect(String(row.rows[0].department)).toBe('Testing');
  });
});
