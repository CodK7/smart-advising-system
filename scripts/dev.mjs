// `npm run dev`: API server (Node + SQLite) on 3001 and Vite on 5173, together.
// Vite proxies /api to the API, so the browser sees one origin (http://localhost:5173).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const viteBin = join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const API_PORT = '3001';

// Development always runs against the local SQLite file, whatever .env.local says.
const apiEnv = {
  ...process.env,
  NODE_ENV: 'development',
  PORT: API_PORT,
  DATABASE_URL: '',
};
const viteEnv = { ...process.env, NODE_ENV: 'development' };

const children = [
  spawn(process.execPath, ['--import', 'tsx', 'server.ts'], { env: apiEnv, stdio: 'inherit' }),
  spawn(process.execPath, [viteBin], { env: viteEnv, stdio: 'inherit' }),
];

let stopping = false;
function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
  process.exitCode = code;
}

for (const child of children) {
  child.once('exit', (code) => stopAll(code ?? 1));
  child.once('error', (error) => {
    console.error('[dev] Could not start a child process:', error.message);
    stopAll(1);
  });
}
process.once('SIGINT', () => stopAll(0));
process.once('SIGTERM', () => stopAll(0));
