import type { Client } from './sqlite.js';
import { STAFF, STUDENTS } from './dataset.js';
import { isValidPasswordHash } from '../server/crypto.js';

/**
 * Fail closed when the runtime database drifts from the official account set.
 * Identity (id, name, email, role) is compared against the dataset. Credentials
 * are not part of the dataset any more; they are only required to be a
 * well-formed scrypt hash, because passwords legitimately change at runtime.
 */
export async function assertOfficialAccountState(
  db: Pick<Client, 'execute'>,
): Promise<void> {
  const expected = [...STAFF, ...STUDENTS];
  const expectedById = new Map(expected.map((person) => [person.id, person]));
  const seal = await db.execute(
    "SELECT value FROM app_metadata WHERE key = 'identity_sealed'",
  );
  if (String(seal.rows[0]?.value ?? '') !== '1') {
    throw new Error('official account set is not sealed');
  }
  const result = await db.execute(
    'SELECT id, name, email, role, password_hash FROM users ORDER BY id',
  );
  if (result.rows.length !== expected.length) {
    throw new Error(`official account count mismatch: expected ${expected.length}, found ${result.rows.length}`);
  }

  for (const row of result.rows) {
    const id = String(row.id);
    const person = expectedById.get(id);
    if (!person) throw new Error(`unexpected account in database: ${id}`);
    const expectedRole = 'role' in person ? person.role : 'Student';
    if (
      String(row.name) !== person.name ||
      String(row.email).toLowerCase() !== person.email.toLowerCase() ||
      String(row.role) !== expectedRole
    ) {
      throw new Error(`official identity mismatch for ${id}`);
    }
    if (!isValidPasswordHash(String(row.password_hash))) {
      throw new Error(`malformed credential hash for ${id}`);
    }
  }
}
