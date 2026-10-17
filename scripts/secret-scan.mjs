// Looks for passwords and keys that should never be in git. Prints WHERE (file and line, or commit)
// and WHAT KIND, never the secret itself.
//   node scripts/secret-scan.mjs            scan every file git tracks (used on every push)
//   node scripts/secret-scan.mjs --history  also scan all past commits (shows what must be revoked)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const RULES = [
  ['Supabase secret key', /sb_secret_[A-Za-z0-9_-]{16,}/],
  ['Groq key', /gsk_[A-Za-z0-9]{20,}/],
  ['Google API key', /AIza[0-9A-Za-z_-]{30,}/],
  ['Private key block', /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/],
  ['Service account private_key field', /"private_key"\s*:\s*"-----BEGIN/],
  ['Meta/WhatsApp token', /\bEAA[A-Za-z0-9]{60,}/],
  ['Database URL with a password', /postgres(?:ql)?:\/\/[^:\s/]+:(?!\*|<|\$|\{|your|password|xxx|PASSWORD)[^@\s]{6,}@/i],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
];
// A JWT is only a leak if it is a service-role key; the public anon key is meant to be in the browser.
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;
const isServiceJwt = text => {
  for (const m of text.matchAll(JWT)) {
    try {
      const payload = JSON.parse(Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
      if (payload.role === 'service_role') return true;
    } catch { /* not a real token */ }
  }
  return false;
};

const ALLOW_FILES = [/^package-lock\.json$/, /\.(png|jpe?g|gif|ico|pdf|gz|db|woff2?)$/i, /^scripts\/secret-scan\.mjs$/];
const findings = [];

function scanText(where, text) {
  for (const [kind, re] of RULES) {
    const m = re.exec(text);
    if (m) {
      const line = text.slice(0, m.index).split('\n').length;
      findings.push({ where: `${where}:${line}`, kind });
    }
  }
  if (isServiceJwt(text)) findings.push({ where, kind: 'Supabase service_role JWT' });
}

const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 512 });

// 1. current files
for (const file of git(['ls-files']).split('\n').filter(Boolean)) {
  if (ALLOW_FILES.some(r => r.test(file))) continue;
  if (/^\.env($|\.)/.test(file.split('/').pop() || '') && !/example|sample/.test(file)) {
    findings.push({ where: file, kind: 'An .env file is tracked by git' });
    continue;
  }
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
  scanText(file, text);
}

// 2. history (optional, slower)
if (process.argv.includes('--history')) {
  const commits = git(['rev-list', '--all']).split('\n').filter(Boolean);
  const seen = new Set();
  for (const c of commits) {
    let diff;
    try { diff = git(['show', '--format=', '--no-color', '-U0', c]); } catch { continue; }
    const added = diff.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).join('\n');
    const before = findings.length;
    scanText(`commit ${c.slice(0, 8)}`, added);
    for (let i = findings.length - 1; i >= before; i--) {
      const key = findings[i].kind;
      if (seen.has(key)) continue; // report each kind once, with the first commit found going back in time
      seen.add(key);
    }
  }
}

if (findings.length === 0) {
  console.log('No secrets found.');
  process.exit(0);
}
const byKind = new Map();
for (const f of findings) {
  if (!byKind.has(f.kind)) byKind.set(f.kind, []);
  byKind.get(f.kind).push(f.where);
}
console.log('POSSIBLE SECRETS FOUND (values hidden):');
for (const [kind, where] of byKind) console.log(`- ${kind}: ${where.length} place(s), for example ${where.slice(0, 3).join(', ')}`);
process.exit(1);
