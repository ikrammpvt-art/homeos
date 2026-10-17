// Puts a backup back into Supabase. Safe to run again: rows that already exist are never overwritten.
//   set -a; . ./.env; set +a
//   node scripts/restore-backup.mjs backups/homeos-2026-10-17-0200.hosbk --private-key ~/homeos-backup-keys/backup-private.pem --dry-run
//   (then the same line without --dry-run)
// Restores into the project named by SUPABASE_A_URL, which must already have the tables (supabase/migrations 0001..).
// People sign in again with "forgot password" or Google: passwords cannot be saved in a backup.
import fs from 'node:fs';
import { decryptBackup, restoreBackup } from './backup-lib.mjs';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--') && a !== args[args.indexOf('--private-key') + 1]);
const keyPath = args[args.indexOf('--private-key') + 1];
const dryRun = args.includes('--dry-run');
const { SUPABASE_A_URL: url, SUPABASE_A_SECRET_KEY: secret } = process.env;
if (!file || !keyPath || args.indexOf('--private-key') < 0 || !url || !secret) {
  console.error('Usage: restore-backup.mjs <file.hosbk> --private-key <backup-private.pem> [--dry-run]   (needs SUPABASE_A_URL, SUPABASE_A_SECRET_KEY)');
  process.exit(1);
}

const backup = JSON.parse(decryptBackup(fs.readFileSync(file), fs.readFileSync(keyPath, 'utf8')).toString('utf8'));
console.log(`Backup made ${backup.createdAt}${backup.partial ? ' (one clinic only)' : ''}`);
console.log(`Target: ${new URL(url).hostname}${dryRun ? '   (dry run, nothing is written)' : ''}`);
const added = await restoreBackup(backup, { url, secret, dryRun, log: m => console.log('  ' + m) });
console.log(dryRun ? 'Would add:' : 'Added:');
console.table(added);
