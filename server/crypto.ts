/**
 * Password and credential hashing.
 *
 * Uses scrypt, so there is no native dependency to compile and nothing extra
 * to install. Each hash carries its own random salt and the work factor used
 * to produce it, so the cost can be raised later without invalidating
 * existing hashes.
 *
 * Stored formats:
 *   scrypt$<log2 N>$<salt-hex>$<key-hex>   current (N = 2^17 by default)
 *   scrypt$<salt-hex>$<key-hex>            legacy (N = 2^14); still verifies
 */

import { createHash, scrypt as scryptCb, timingSafeEqual, webcrypto } from 'node:crypto';
import { promisify } from 'node:util';

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  webcrypto.getRandomValues(bytes);
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

const scryptRaw = promisify(scryptCb) as unknown as (
  password: string | Uint8Array,
  salt: string | Uint8Array,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
/** Hashes written before the work factor was recorded in the string use N = 2^14. */
const LEGACY_LOG_N = 14;
const DEFAULT_LOG_N = 17;
const MIN_LOG_N = 14;
const MAX_LOG_N = 20;
/** scrypt needs 128 * N * r bytes; N = 2^17 is 128 MiB, above Node's default 32 MiB cap. */
const memoryFor = (logN: number) => 2 * 128 * 2 ** logN * SCRYPT_R;
/** At most this many derivations run at once so concurrent logins cannot exhaust memory. */
const MAX_CONCURRENT_DERIVATIONS = 2;
// eslint-disable-next-line no-control-regex -- passwords containing C0 controls are intentionally rejected.
const PASSWORD_CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]/;
const SALT_PATTERN = new RegExp(`^[0-9a-f]{${SALT_LENGTH * 2}}$`, 'i');
const KEY_PATTERN = new RegExp(`^[0-9a-f]{${KEY_LENGTH * 2}}$`, 'i');

/**
 * Work factor for newly created hashes: N = 2^17. Outside production,
 * SCRYPT_LOG_N may lower it (never below 2^14) so test suites stay fast.
 */
export function currentScryptLogN(): number {
  if (process.env.NODE_ENV === 'production') return DEFAULT_LOG_N;
  const configured = Number(process.env.SCRYPT_LOG_N);
  return Number.isInteger(configured) ? Math.min(MAX_LOG_N, Math.max(MIN_LOG_N, configured)) : DEFAULT_LOG_N;
}

let activeDerivations = 0;
const derivationQueue: Array<() => void> = [];

async function derive(secret: string, salt: Uint8Array, logN: number): Promise<Uint8Array> {
  if (activeDerivations >= MAX_CONCURRENT_DERIVATIONS) {
    await new Promise<void>((resolve) => derivationQueue.push(resolve));
  } else {
    activeDerivations += 1;
  }
  try {
    const derived = await scryptRaw(secret.normalize('NFKC'), salt, KEY_LENGTH, {
      N: 2 ** logN,
      r: SCRYPT_R,
      p: SCRYPT_P,
      maxmem: memoryFor(logN),
    });
    return derived instanceof Uint8Array ? derived : new Uint8Array(derived);
  } finally {
    // Hand the slot straight to the next waiter, or release it.
    const next = derivationQueue.shift();
    if (next) next();
    else activeDerivations -= 1;
  }
}

/** Hash a secret. Returns `scrypt$<log2 N>$<salt-hex>$<key-hex>`. */
export async function hashSecret(secret: string): Promise<string> {
  const logN = currentScryptLogN();
  const salt = randomBytes(SALT_LENGTH);
  const key = await derive(secret, salt, logN);
  return `scrypt$${logN}$${bytesToHex(salt)}$${bytesToHex(key)}`;
}

interface ParsedHash {
  logN: number;
  saltHex: string;
  keyHex: string;
}

function parseHash(stored: string | null | undefined): ParsedHash | null {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  if (parts[0] !== 'scrypt') return null;
  if (parts.length === 3 && SALT_PATTERN.test(parts[1]) && KEY_PATTERN.test(parts[2])) {
    return { logN: LEGACY_LOG_N, saltHex: parts[1], keyHex: parts[2] };
  }
  if (parts.length === 4 && /^\d{2}$/.test(parts[1]) && SALT_PATTERN.test(parts[2]) && KEY_PATTERN.test(parts[3])) {
    const logN = Number(parts[1]);
    if (logN >= MIN_LOG_N && logN <= MAX_LOG_N) return { logN, saltHex: parts[2], keyHex: parts[3] };
  }
  return null;
}

/** True when `stored` is a scrypt hash that verifySecret can check. */
export function isValidPasswordHash(stored: string | null | undefined): boolean {
  return parseHash(stored) !== null;
}

/**
 * Verify a secret against a stored hash. Always performs a full derivation
 * and a constant-time compare so that a missing or malformed hash does not
 * return measurably faster than a wrong password.
 */
export async function verifySecret(secret: string, stored: string | null | undefined): Promise<boolean> {
  const parsed = parseHash(stored);
  const logN = parsed?.logN ?? currentScryptLogN();
  const salt = hexToBytes(parsed?.saltHex ?? '00'.repeat(SALT_LENGTH));
  const expected = hexToBytes(parsed?.keyHex ?? '00'.repeat(KEY_LENGTH));
  const derived = await derive(secret, salt, logN);
  if (!parsed) return false;
  return timingSafeEqual(derived, expected);
}

/** A cryptographically random session token. */
export function newSessionToken(): string {
  return bytesToHex(randomBytes(32));
}

/** Store only a one-way digest of bearer session tokens. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const TEMP_PASSWORD_ALPHABET = {
  letters: 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz',
  digits: '23456789',
  symbols: '!#$%*+-=?@_',
};

/**
 * A random 16-character temporary password that satisfies
 * validatePasswordStrength. Shown once to an administrator, never stored.
 */
export function generateTemporaryPassword(): string {
  const all = Object.values(TEMP_PASSWORD_ALPHABET).join('');
  const pick = (set: string) => {
    // Rejection sampling removes modulo bias.
    const limit = 256 - (256 % set.length);
    for (;;) {
      const [byte] = randomBytes(1);
      if (byte < limit) return set[byte % set.length];
    }
  };
  const chars = [
    pick(TEMP_PASSWORD_ALPHABET.letters),
    pick(TEMP_PASSWORD_ALPHABET.digits),
    pick(TEMP_PASSWORD_ALPHABET.symbols),
  ];
  while (chars.length < 16) chars.push(pick(all));
  // Fisher-Yates shuffle so the guaranteed classes are not always first.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const [byte] = randomBytes(1);
    const j = byte % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/**
 * Returns null when the password is acceptable, otherwise a stable `code` plus
 * an English fallback `message`. The client translates the code, so these
 * strings are never what an Arabic user sees.
 */
export function validatePasswordStrength(
  password: string,
): { code: string; message: string } | null {
  if (typeof password !== 'string' || password.length < 12) {
    return { code: 'PASSWORD_TOO_SHORT', message: 'Password must be at least 12 characters long.' };
  }
  if (password.length > 200) {
    return { code: 'PASSWORD_TOO_LONG', message: 'Password must be at most 200 characters long.' };
  }
  if (
    !/\p{L}/u.test(password) ||
    !/\p{N}/u.test(password) ||
    !/[^\p{L}\p{N}\s]/u.test(password) ||
    PASSWORD_CONTROL_CHARACTERS.test(password)
  ) {
    return {
      code: 'PASSWORD_COMPLEXITY',
      message: 'Password must contain a letter, a digit, and a non-whitespace symbol.',
    };
  }
  return null;
}
