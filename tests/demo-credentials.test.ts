// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planInitialCredentials } from '../database/credentials.js';
import { STAFF, STUDENTS } from '../database/dataset.js';
import { isValidPasswordHash } from '../server/crypto.js';

const accountIds = [...STAFF, ...STUDENTS].map((person) => person.id);

afterEach(() => vi.unstubAllEnvs());

describe('initial account passwords', () => {
  it('gives every account its published demo password by default', async () => {
    vi.stubEnv('SEED_INITIAL_PASSWORD', '');
    vi.stubEnv('SAS_INTERNAL_TEST_PASSWORD_HASH', '');
    const plan = await planInitialCredentials(accountIds);
    expect(plan.mode).toBe('official-pdf-scrypt');
    for (const id of accountIds) expect(isValidPasswordHash(plan.hashes.get(id) ?? ''), id).toBe(true);
    expect(new Set(accountIds.map((id) => plan.hashes.get(id))).size).toBe(accountIds.length);
  });

  it('uses SEED_INITIAL_PASSWORD instead when it is set, and rejects a weak one', async () => {
    vi.stubEnv('SAS_INTERNAL_TEST_PASSWORD_HASH', '');
    vi.stubEnv('SCRYPT_LOG_N', '14');
    vi.stubEnv('SEED_INITIAL_PASSWORD', 'Test-Setup-Password-2026!');
    expect((await planInitialCredentials(accountIds.slice(0, 1))).mode).toBe('initial-password-scrypt');
    vi.stubEnv('SEED_INITIAL_PASSWORD', 'short');
    await expect(planInitialCredentials(accountIds)).rejects.toThrow('SEED_INITIAL_PASSWORD rejected');
  });
});
