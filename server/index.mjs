import { serve } from '@hono/node-server';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app.mjs';
import { getDatabase, resolveDataDir } from './db.mjs';

const port = Number(process.env.AMAS_API_PORT ?? '8787');
const hostname = process.env.AMAS_API_HOST ?? '127.0.0.1';

// Eagerly bring up the SQLite connection + run migrations before binding.
getDatabase();

// Helpful hint: the legacy server used JSON files. If they're still lying
// around, surface a single-line warning so they don't confuse future readers.
const dataDir = resolveDataDir();
const legacyFiles = [
  'app-domain-snapshot.json',
  'professor-applications.json',
  'auth-users.json',
  'auth-sessions.json',
];
const strayLegacy = legacyFiles.filter((name) => existsSync(path.join(dataDir, name)));
if (strayLegacy.length > 0) {
  console.warn(
    `AMAS API: found stale legacy JSON files in ${dataDir} (${strayLegacy.join(', ')}) — safe to delete; SQLite is now the source of truth.`,
  );
}

const app = createApp();

serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`AMAS API listening on http://${hostname}:${info.port}`);
});
