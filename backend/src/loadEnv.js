// Local dev convenience: read backend/.env if it exists. Never in production (Docker passes the root .env in).
// Values already set in the real environment win over the file.
import { existsSync } from 'node:fs';

if (process.env.NODE_ENV !== 'production' && existsSync('.env')) process.loadEnvFile('.env');
