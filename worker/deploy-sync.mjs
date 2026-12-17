/**
 * Deploys world-weaver-sync with a device-local CORS origin list.
 *
 * Put your live app origin in:
 *   worker/allowed-origins.local
 * (gitignored). Copy from allowed-origins.local.example to start.
 *
 * Usage: npm run deploy:sync
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const localFile = join(here, 'allowed-origins.local');
const fallback = 'http://localhost:5173,http://localhost:4173';

let origins = fallback;
if (existsSync(localFile)) {
  origins = readFileSync(localFile, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .join(',');
  if (!origins) origins = fallback;
  console.log('Using CORS origins from worker/allowed-origins.local');
} else {
  console.warn(
    'No worker/allowed-origins.local found — deploying with localhost only.\n' +
      'Copy worker/allowed-origins.local.example -> worker/allowed-origins.local\n' +
      'and add your live app URL (e.g. https://world-weaver.<your-account>.workers.dev).',
  );
}

const result = spawnSync(
  'npx',
  [
    'wrangler',
    'deploy',
    '-c',
    'worker/wrangler.toml',
    '--var',
    `ALLOWED_ORIGIN:${origins}`,
  ],
  { stdio: 'inherit', shell: true },
);

process.exit(result.status ?? 1);
