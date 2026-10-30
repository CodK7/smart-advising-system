/**
 * Initial credentials are generated when the database is set up. They are not
 * stored in source control and the dataset carries no password material.
 *
 * Sources, in order:
 *   1. SAS_INTERNAL_TEST_PASSWORD_HASH (NODE_ENV=test only): one shared hash, no forced change.
 *   2. SEED_INITIAL_PASSWORD: one password (min. 12 chars) for every account; users must change it.
 *   3. Otherwise (non-production only): a random temporary password per account,
 *      written to initial-credentials.local.txt (git-ignored, mode 0600) and never printed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { generateTemporaryPassword, hashSecret, isValidPasswordHash, validatePasswordStrength } from '../server/crypto.js';

export interface InitialCredentialPlan {
  mode: 'test-fixture-scrypt' | 'initial-password-scrypt';
  mustChangePassword: boolean;
  hashes: Map<string, string>;
  /** Set when passwords were generated; the file the operator must read and then delete. */
  generatedFile?: string;
}

export const GENERATED_CREDENTIALS_FILE = 'initial-credentials.local.txt';

/** `outputDirectory` receives the generated-passwords file (default: the working directory). */
export async function planInitialCredentials(
  accountIds: readonly string[],
  outputDirectory = process.cwd(),
): Promise<InitialCredentialPlan> {
  const testHash = process.env.SAS_INTERNAL_TEST_PASSWORD_HASH?.trim();
  if (testHash) {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('SAS_INTERNAL_TEST_PASSWORD_HASH is accepted only when NODE_ENV=test.');
    }
    if (!isValidPasswordHash(testHash)) {
      throw new Error('SAS_INTERNAL_TEST_PASSWORD_HASH must be a valid salted scrypt hash.');
    }
    return {
      mode: 'test-fixture-scrypt',
      mustChangePassword: false,
      hashes: new Map(accountIds.map((id) => [id, testHash])),
    };
  }

  const shared = process.env.SEED_INITIAL_PASSWORD;
  if (shared) {
    const weakness = validatePasswordStrength(shared);
    if (weakness) throw new Error(`SEED_INITIAL_PASSWORD rejected: ${weakness.message}`);
    const hashes = new Map<string, string>();
    for (const id of accountIds) hashes.set(id, await hashSecret(shared));
    return { mode: 'initial-password-scrypt', mustChangePassword: true, hashes };
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('SEED_INITIAL_PASSWORD is required to create the initial accounts in production.');
  }

  const hashes = new Map<string, string>();
  const lines: string[] = [];
  for (const id of accountIds) {
    const password = generateTemporaryPassword();
    hashes.set(id, await hashSecret(password));
    lines.push(`${id}\t${password}`);
  }
  const target = path.resolve(outputDirectory, GENERATED_CREDENTIALS_FILE);
  fs.writeFileSync(target, `${lines.join('\n')}\n`, { mode: 0o600 });
  return { mode: 'initial-password-scrypt', mustChangePassword: true, hashes, generatedFile: target };
}
