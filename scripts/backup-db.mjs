// Makes one encrypted backup file of everything in Supabase (tables, sign-in users, photos).
//   set -a; . ./.env; set +a
//   BACKUP_PUBLIC_KEY="$(cat ~/homeos-backup-keys/backup-public.pem)" node scripts/backup-db.mjs [--out backups]
// Prints counts and the file name only, never any patient detail.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exportAll, encryptBackup } from './backup-lib.mjs';

const { SUPABASE_A_URL: url, SUPABASE_A_SECRET_KEY: secret } = process.env;
const publicKey = (process.env.BACKUP_PUBLIC_KEY || '').replace(/\\n/g, '\n');
const outDir = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'backups';
if (!url || !secret || !publicKey.includes('BEGIN PUBLIC KEY')) {
  console.error('Needs SUPABASE_A_URL, SUPABASE_A_SECRET_KEY and BACKUP_PUBLIC_KEY (the contents of backup-public.pem).');
  process.exit(1);
}

const { backup, counts } = await exportAll({ url, secret });
const file = encryptBackup(Buffer.from(JSON.stringify(backup)), publicKey);
fs.mkdirSync(outDir, { recursive: true });
const name = `homeos-${backup.createdAt.slice(0, 10)}-${backup.createdAt.slice(11, 16).replace(':', '')}.hosbk`;
const full = path.join(outDir, name);
fs.writeFileSync(full, file, { mode: 0o600 });
console.log(`Backup written: ${full}`);
console.log(`Size: ${(file.length / 1024).toFixed(1)} KB   sha256: ${crypto.createHash('sha256').update(file).digest('hex')}`);
console.table(counts);
