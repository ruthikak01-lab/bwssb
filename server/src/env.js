// Loads server/.env (if present) into process.env before anything reads it.
// Variables already set in the shell take priority.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const file = join(dirname(fileURLToPath(import.meta.url)), '../.env');
if (existsSync(file)) process.loadEnvFile(file);
