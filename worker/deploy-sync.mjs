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

function validateOrigins(rawLines) {
  const valid = [];
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed.includes('<') || trimmed.includes('>')) {
      throw new Error(`Invalid placeholder origin in allowed-origins.local: "${trimmed}"`);
    }
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`Invalid origin URL in allowed-origins.local: "${trimmed}"`);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`Origin must use http: or https:: "${trimmed}"`);
    }
    valid.push(parsed.origin);
  }
  return valid;
}

const here = dirname(fileURLToPath(import.meta.url));
const localFile = join(here, 'allowed-origins.local');
const fallback = 'http://localhost:5173,http://localhost:4173';

let origins = fallback;
if (existsSync(localFile)) {
  const parsedOrigins = validateOrigins(readFileSync(localFile, 'utf8').split(/\r?\n/));
  if (parsedOrigins.length > 0) {
    origins = parsedOrigins.join(',');
  }
  console.log('Using CORS origins from worker/allowed-origins.local');
} else {
  console.warn(
    'No worker/allowed-origins.local found — deploying with localhost only.\n' +
      'Copy worker/allowed-origins.local.example -> worker/allowed-origins.local\n' +
      'and add your live app URL (e.g. https://world-weaver.example.workers.dev).',
  );
}

const wranglerBin = join(here, '..', 'node_modules', 'wrangler', 'bin', 'wrangler.js');
if (!existsSync(wranglerBin)) {
  console.error(`Could not find local wrangler binary at ${wranglerBin}. Run npm install first.`);
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [
    wranglerBin,
    'deploy',
    '-c',
    'worker/wrangler.toml',
    '--var',
    `ALLOWED_ORIGIN:${origins}`,
  ],
  { stdio: 'inherit', shell: false },
);

process.exit(result.status ?? 1);
