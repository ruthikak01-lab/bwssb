import './env.js';
import http from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, setupDatabase, LOCAL_DATA_DIR } from './db/index.js';
import { createApp } from './app.js';
import { attachRealtime } from './realtime.js';
import { supabaseAuthEnabled, checkSupabaseAuthConfig } from './auth.js';

// For local runs without configuration, create a sign-in secret once and keep it
// in the local data folder (not committed).
if (!process.env.JWT_SECRET) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '../data/.jwt-secret');
  if (!existsSync(file)) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 }); }
  process.env.JWT_SECRET = readFileSync(file, 'utf8').trim();
}

checkSupabaseAuthConfig();
const pool = createPool();
console.log(process.env.SUPABASE_DB_URL ? 'Database: Supabase PostgreSQL (SUPABASE_DB_URL)'
  : process.env.DATABASE_URL ? 'Database: PostgreSQL server from DATABASE_URL'
  : `Database: embedded, stored in ${LOCAL_DATA_DIR}`);
console.log(`Sign-in: ${supabaseAuthEnabled() ? `Supabase Auth (${process.env.SUPABASE_URL})` : 'local email and password'}`);
await setupDatabase(pool);

const server = http.createServer();
const realtime = attachRealtime(server);
server.on('request', createApp(pool, realtime));

const port = Number(process.env.PORT || 4000);
server.listen(port, () => console.log(`BWSSD.ai server listening on http://localhost:${port}`));
