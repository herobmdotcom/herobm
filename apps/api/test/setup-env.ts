/**
 * E2E test setup — loads .env from the project root so that the auth service
 * and drizzle module can read POSTGRES_*, ADMIN_PASSWORD etc.
 */
export {};
import * as fs from 'fs';
import * as path from 'path';

const rootDir = path.resolve(__dirname, '..', '..', '..');

let envFileName = '.env';
const profilePath = path.join(rootDir, '.active_profile');
if (fs.existsSync(profilePath)) {
  const profileName = fs.readFileSync(profilePath, 'utf-8').trim();
  if (profileName) {
    envFileName = `.env.${profileName}`;
  }
}

const envPath = path.join(rootDir, envFileName);
if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, 'utf-8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex < 0) continue;
    const key = trimmed.slice(0, eqIndex);
    const value = trimmed.slice(eqIndex + 1);
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

// Force the application to use the discrete POSTGRES_* components
// (which we can override with cross-env) rather than a hardcoded URL from .env
delete process.env.DATABASE_URL;

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'test-secret-value-for-e2e';
}
if (!process.env.SETUP_TOKEN) {
  process.env.SETUP_TOKEN = 'test-setup-token';
}

if (!process.env.ADMIN_PASSWORD) {
  process.env.ADMIN_PASSWORD = process.env.DEV_ADMIN_PASSWORD || 'herobmadmin'; // TEST_CREDENTIAL
}

// Ensure NODE_ENV is test so throttlers use higher limits during tests
process.env.NODE_ENV = 'test';

// Prevent ambient TEST_API_URL from routing isolated PGlite E2E specs to an external live server
if (process.env.USE_PGLITE === 'true') {
  delete process.env.TEST_API_URL;
}

// Guard localhost and ephemeral ports against ambient proxy interception
const loopbackBypass = 'localhost,127.0.0.1,::1';
process.env.NO_PROXY = process.env.NO_PROXY
  ? `${process.env.NO_PROXY},${loopbackBypass}`
  : loopbackBypass;
process.env.no_proxy = process.env.no_proxy
  ? `${process.env.no_proxy},${loopbackBypass}`
  : loopbackBypass;
