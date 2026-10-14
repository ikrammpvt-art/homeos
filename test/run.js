import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'homeo-tests-'));
for (const key of ['SUPABASE_URL', 'VITE_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY', 'GOOGLE_SERVICE_ACCOUNT_KEY', 'GOOGLE_SHEETS_PRIVATE_KEY']) delete process.env[key];
process.env.NODE_ENV = 'test';
delete process.env.PRIVACY_APPROVED_VENDORS;
delete process.env.HOMEO_DATA_DIR;
process.env.JWT_SECRET = 'synthetic-test-secret-with-at-least-32-characters';
process.chdir(scratch);
try {
  await import(pathToFileURL(path.join(root, 'test/suite.js')));
  await import(pathToFileURL(path.join(root, 'test/regressions.js')));
  await import(pathToFileURL(path.join(root, 'test/privacy.js')));
  await import(pathToFileURL(path.join(root, 'test/integrations.js')));
  await import(pathToFileURL(path.join(root, 'test/voice.js')));
} finally {
  process.chdir(root);
  fs.rmSync(scratch, { recursive: true, force: true });
}
