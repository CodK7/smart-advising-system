/**
 * AI privacy controls: explicit consent, a per-user daily quota that survives
 * restarts, and automatic deletion of old AI conversations.
 */
import type { Client } from '../database/sqlite.js';
import { auditStatement, type AuditContext } from './audit.js';

/** AI conversations are deleted after this many days. */
export const CHAT_RETENTION_DAYS = 90;
/** AI requests per user per UTC day (answered locally once exceeded). */
export const AI_DAILY_LIMIT = 40;

export async function setAiConsent(db: Client, userId: string, accepted: boolean, audit: AuditContext): Promise<void> {
  const statements = [
    {
      sql: accepted
        ? "UPDATE users SET ai_consent_at = datetime('now') WHERE id = ?"
        : 'UPDATE users SET ai_consent_at = NULL WHERE id = ?',
      args: [userId],
    },
    auditStatement(audit, { action: accepted ? 'ai.consent.granted' : 'ai.consent.withdrawn', targetId: userId }),
  ];
  // Withdrawing consent also removes what the user already shared with the assistant.
  if (!accepted) statements.push({ sql: 'DELETE FROM chat_messages WHERE user_id = ?', args: [userId] });
  await db.batch(statements, 'write');
}

export async function hasAiConsent(db: Client, userId: string): Promise<boolean> {
  const rs = await db.execute({ sql: 'SELECT ai_consent_at FROM users WHERE id = ?', args: [userId] });
  return rs.rows.length > 0 && rs.rows[0].ai_consent_at !== null && rs.rows[0].ai_consent_at !== undefined;
}

/** Atomically count one AI request for today. False when the daily limit is already reached. */
export async function consumeAiQuota(db: Client, userId: string, now = new Date()): Promise<boolean> {
  const day = now.toISOString().slice(0, 10);
  const rs = await db.execute({
    sql: `INSERT INTO ai_usage (user_id, day, count) VALUES (?, ?, 1)
          ON CONFLICT (user_id, day) DO UPDATE SET count = ai_usage.count + 1
          WHERE ai_usage.count < ?
          RETURNING count`,
    args: [userId, day, AI_DAILY_LIMIT],
  });
  return rs.rows.length > 0;
}

/** Hourly housekeeping: expired AI conversations and old quota counters. */
export async function purgeExpiredAiData(db: Client): Promise<void> {
  await db.execute(`DELETE FROM chat_messages WHERE created_at < datetime('now', '-${CHAT_RETENTION_DAYS} days')`);
  const oldestDay = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await db.execute({ sql: 'DELETE FROM ai_usage WHERE day < ?', args: [oldestDay] });
}
