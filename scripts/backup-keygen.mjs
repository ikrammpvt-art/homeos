// Makes the key pair for encrypted backups. Run it ONCE, on your own computer.
//   node scripts/backup-keygen.mjs ~/homeos-backup-keys
// - backup-public.pem  : can only LOCK backups. Safe to put in GitHub as the secret BACKUP_PUBLIC_KEY.
// - backup-private.pem : can UNLOCK backups. Keep it offline (password manager file or USB). Never put it
//                        in this folder, in GitHub, or in chat. Lose it and the backups cannot be read.
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPair } from './backup-lib.mjs';

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: node scripts/backup-keygen.mjs <folder outside the project, for example ~/homeos-backup-keys>');
  process.exit(1);
}
const target = path.resolve(dir.replace(/^~/, process.env.HOME || '~'));
if (target.startsWith(process.cwd())) {
  console.error('Pick a folder OUTSIDE the project so the private key can never be committed.');
  process.exit(1);
}
fs.mkdirSync(target, { recursive: true, mode: 0o700 });
const pub = path.join(target, 'backup-public.pem');
const priv = path.join(target, 'backup-private.pem');
if (fs.existsSync(pub) || fs.existsSync(priv)) {
  console.error('Keys already exist there. Not overwriting. Pick another folder.');
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPair();
fs.writeFileSync(pub, publicKey, { mode: 0o644 });
fs.writeFileSync(priv, privateKey, { mode: 0o600 });
console.log(`Public key : ${pub}`);
console.log(`Private key: ${priv}  <- copy this to a safe offline place now`);
