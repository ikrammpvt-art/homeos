// Makes one encrypted backup file of everything in Supabase (tables, sign-in users, photos).
//   set -a; . ./.env; set +a
//   BACKUP_PUBLIC_KEY="$(cat ~/homeos-backup-keys/backup-public.pem)" node scripts/backup-db.mjs [--out backups]
// In the nightly Cloud Run job:  node scripts/backup-db.mjs --gcs <bucket>   (uploads instead of writing a local file)
// Prints counts and the file name only, never any patient detail. Exits non-zero on any failure, so the job shows red.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exportAll, encryptBackup } from './backup-lib.mjs';
import { uploadToGcs } from './backup-gcs.mjs';

const argValue = (flag) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);
const { SUPABASE_A_URL: url, SUPABASE_A_SECRET_KEY: secret } = process.env;
const publicKey = (process.env.BACKUP_PUBLIC_KEY || '').replace(/\\n/g, '\n');
const outDir = argValue('--out') || 'backups';
const bucket = argValue('--gcs');
if (!url || !secret || !publicKey.includes('BEGIN PUBLIC KEY')) {
  console.error('Needs SUPABASE_A_URL, SUPABASE_A_SECRET_KEY and BACKUP_PUBLIC_KEY (the contents of backup-public.pem).');
  process.exit(1);
}

const { backup, counts } = await exportAll({ url, secret });
const file = encryptBackup(Buffer.from(JSON.stringify(backup)), publicKey);
const name = `homeos-${backup.createdAt.slice(0, 10)}-${backup.createdAt.slice(11, 16).replace(':', '')}.hosbk`;
const sha256 = crypto.createHash('sha256').update(file).digest('hex');

if (bucket) {
  const saved = await uploadToGcs({ bucket, name: `${backup.createdAt.slice(0, 7)}/${name}`, body: file });
  console.log(`Backup uploaded: gs://${saved.bucket}/${saved.name}`);
} else {
  fs.mkdirSync(outDir, { recursive: true });
  const full = path.join(outDir, name);
  fs.writeFileSync(full, file, { mode: 0o600 });
  console.log(`Backup written: ${full}`);
}
console.log(`Size: ${(file.length / 1024).toFixed(1)} KB   sha256: ${sha256}`);
console.table(counts);
