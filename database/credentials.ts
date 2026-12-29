/**
 * Passwords given to the accounts when a database is first created. Passwords
 * are fixed: the application offers no change or reset.
 *
 * Sources, in order:
 *   1. SAS_INTERNAL_TEST_PASSWORD_HASH (NODE_ENV=test only): one shared hash.
 *   2. SEED_INITIAL_PASSWORD: one password (min. 12 chars) for every account.
 *   3. Otherwise: the published demo passwords (database/demo-credentials.ts).
 */
import { hashSecret, isValidPasswordHash, validatePasswordStrength } from '../server/crypto.js';
import { DEMO_PASSWORD_HASHES } from './demo-credentials.js';

export interface InitialCredentialPlan {
  mode: 'test-fixture-scrypt' | 'initial-password-scrypt' | 'official-pdf-scrypt';
  hashes: ReadonlyMap<string, string>;
}

export async function planInitialCredentials(accountIds: readonly string[]): Promise<InitialCredentialPlan> {
  const testHash = process.env.SAS_INTERNAL_TEST_PASSWORD_HASH?.trim();
  if (testHash) {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('SAS_INTERNAL_TEST_PASSWORD_HASH is accepted only when NODE_ENV=test.');
    }
    if (!isValidPasswordHash(testHash)) {
      throw new Error('SAS_INTERNAL_TEST_PASSWORD_HASH must be a valid salted scrypt hash.');
    }
    return { mode: 'test-fixture-scrypt', hashes: new Map(accountIds.map((id) => [id, testHash])) };
  }

  const shared = process.env.SEED_INITIAL_PASSWORD;
  if (shared) {
    const weakness = validatePasswordStrength(shared);
    if (weakness) throw new Error(`SEED_INITIAL_PASSWORD rejected: ${weakness.message}`);
    const hashes = new Map<string, string>();
    for (const id of accountIds) hashes.set(id, await hashSecret(shared));
    return { mode: 'initial-password-scrypt', hashes };
  }

  const missing = accountIds.filter((id) => !DEMO_PASSWORD_HASHES.has(id));
  if (missing.length > 0) throw new Error(`No demo password for: ${missing.join(', ')}`);
  return { mode: 'official-pdf-scrypt', hashes: DEMO_PASSWORD_HASHES };
}
