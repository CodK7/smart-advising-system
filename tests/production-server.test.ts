/**
 * Integration test: boots the real server with NODE_ENV=production and checks
 * the behaviour that only exists in production (Secure cookie, HSTS, trusted
 * HTTPS origin), plus the fail-closed startup on an invalid database.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STUDENTS } from '../database/dataset.js';

const ORIGIN = 'https://advising.example.test';
const SETUP_PASSWORD = 'Test-Setup-Password-2026!';
const directory = mkdtempSync(join(tmpdir(), 'codk7-prod-'));
const databasePath = join(directory, 'production.sqlite');
let server: ChildProcess | undefined;
let baseUrl = '';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => (address && typeof address !== 'string' ? resolve(address.port) : reject(new Error('no port'))));
    });
  });
}

function productionEnv(port: number, dbPath: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    DATABASE_PATH: dbPath,
    APP_ORIGIN: ORIGIN,
    DATABASE_URL: '',
    GEMINI_API_KEY: '',
  };
}

function stop(child: ChildProcess | undefined): void {
  if (!child?.pid) return;
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ }
  } else {
    child.kill('SIGTERM');
  }
}

beforeAll(async () => {
  // Seed with NODE_ENV=test so the seeder accepts a fast hash; the credential
  // mode it records ('initial-password-scrypt') is the one production accepts.
  execFileSync(process.execPath, ['--import', 'tsx', 'database/seed.ts'], {
    stdio: 'ignore',
    env: { ...process.env, NODE_ENV: 'test', DATABASE_PATH: databasePath, SEED_INITIAL_PASSWORD: SETUP_PASSWORD, SCRYPT_LOG_N: '14' },
  });
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: productionEnv(port, databasePath),
    stdio: 'ignore',
  });
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      if ((await fetch(`${baseUrl}/api/health`)).ok) return;
    } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Production server did not start in time.');
}, 60_000);

afterAll(() => {
  stop(server);
  rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('server started with NODE_ENV=production', () => {
  it('sets a Secure, HttpOnly session cookie when signing in from the trusted HTTPS origin', async () => {
    const response = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ identifier: STUDENTS[0].id, password: SETUP_PASSWORD }),
    });
    expect(response.status).toBe(200);
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('rejects a sign-in from any other origin', async () => {
    const response = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://attacker.example.test' },
      body: JSON.stringify({ identifier: STUDENTS[0].id, password: SETUP_PASSWORD }),
    });
    expect(response.status).toBe(403);
  });

  it('sends HSTS and framing protections on API and non-API routes alike', async () => {
    for (const path of ['/api/health', '/', '/some/spa/route']) {
      const response = await fetch(`${baseUrl}${path}`);
      expect(response.headers.get('strict-transport-security'), path).toContain('max-age=');
      expect(response.headers.get('x-frame-options'), path).toBe('DENY');
      expect(response.headers.get('content-security-policy'), path).toContain("frame-ancestors 'none'");
    }
  });

  it('rejects oversized request bodies even without a Content-Length header', async () => {
    const response = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      // A streamed body is sent chunked, i.e. with no Content-Length to trust.
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify({ identifier: 'x', password: 'y'.repeat(70 * 1024) })));
          controller.close();
        },
      }),
      duplex: 'half',
    } as RequestInit);
    expect(response.status).toBe(413);
  });
});

describe('fail-closed startup', () => {
  it('exits non-zero in production when the database does not validate', async () => {
    const emptyDirectory = mkdtempSync(join(tmpdir(), 'codk7-prod-empty-'));
    const port = await freePort();
    const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
      env: productionEnv(port, join(emptyDirectory, 'empty.sqlite')),
      stdio: 'ignore',
    });
    try {
      const code = await new Promise<number | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 45_000);
        child.once('exit', (exitCode) => { clearTimeout(timer); resolve(exitCode); });
      });
      expect(code).toBe(1);
    } finally {
      stop(child);
      rmSync(emptyDirectory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, 60_000);
});
