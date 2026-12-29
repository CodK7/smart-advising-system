/**
 * Append-only audit trail. Sensitive changes write their audit row through the
 * same transaction as the change itself, so one cannot exist without the other.
 * Never put passwords, hashes or message text in `detail`; record field names.
 */
import type { Client, Row } from '../database/sqlite.js';

export interface AuditContext {
  actorId: string | null;
  ip: string | null;
}

export interface AuditEvent {
  action: string;
  targetId?: string | null;
  detail?: Record<string, unknown>;
}

export interface AuditWriter {
  execute: Client['execute'];
}

const DETAIL_LIMIT = 1000;

/** Write one audit row with the caller's executor (pass the open transaction). */
export async function writeAudit(executor: AuditWriter, context: AuditContext, event: AuditEvent): Promise<void> {
  const detail = event.detail ? JSON.stringify(event.detail).slice(0, DETAIL_LIMIT) : null;
  await executor.execute({
    sql: 'INSERT INTO audit_log (actor_id, action, target_id, ip, detail) VALUES (?, ?, ?, ?, ?)',
    args: [context.actorId, event.action, event.targetId ?? null, context.ip?.slice(0, 64) ?? null, detail],
  });
}

/** The same statement as an element of `db.batch([...])`, which is one transaction. */
export function auditStatement(context: AuditContext, event: AuditEvent) {
  return {
    sql: 'INSERT INTO audit_log (actor_id, action, target_id, ip, detail) VALUES (?, ?, ?, ?, ?)',
    args: [
      context.actorId,
      event.action,
      event.targetId ?? null,
      context.ip?.slice(0, 64) ?? null,
      event.detail ? JSON.stringify(event.detail).slice(0, DETAIL_LIMIT) : null,
    ],
  };
}

export interface AuditEntry {
  id: number;
  createdAt: string;
  actorId: string | null;
  action: string;
  targetId: string | null;
  ip: string | null;
  detail: string | null;
}

function toEntry(row: Row): AuditEntry {
  return {
    id: Number(row.id),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    actorId: row.actor_id === null ? null : String(row.actor_id),
    action: String(row.action),
    targetId: row.target_id === null ? null : String(row.target_id),
    ip: row.ip === null ? null : String(row.ip),
    detail: row.detail === null ? null : String(row.detail),
  };
}

/** Newest first; `before` is the id of the last row of the previous page. */
export async function listAudit(db: Client, limit: number, before?: number): Promise<{ entries: AuditEntry[]; nextBefore: number | null }> {
  const pageSize = Math.min(Math.max(Math.trunc(limit) || 50, 1), 200);
  const rs = before
    ? await db.execute({ sql: 'SELECT * FROM audit_log WHERE id < ? ORDER BY id DESC LIMIT ?', args: [before, pageSize + 1] })
    : await db.execute({ sql: 'SELECT * FROM audit_log ORDER BY id DESC LIMIT ?', args: [pageSize + 1] });
  const entries = rs.rows.slice(0, pageSize).map(toEntry);
  return { entries, nextBefore: rs.rows.length > pageSize ? entries[entries.length - 1].id : null };
}
