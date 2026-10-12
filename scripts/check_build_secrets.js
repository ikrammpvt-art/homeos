import fs from 'node:fs';
import path from 'node:path';

const patterns = [
  /sb_secret_[A-Za-z0-9_-]{20,}/,
  /gsk_[A-Za-z0-9]{30,}/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /GOCSPX-[A-Za-z0-9_-]{16,}/,
  /github_pat_[A-Za-z0-9_]{30,}/,
  /gh[opusr]_[A-Za-z0-9]{30,}/,
  /-----BEGIN (?:RSA )?PRIVATE KEY-----/,
];
const found = [];
function scan(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) scan(file);
    else if (/\.(?:js|html|json|css|map)$/.test(file)) {
      const content = fs.readFileSync(file, 'utf8');
      const legacyServiceKey = (content.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || []).some(token => {
        try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).role === 'service_role'; }
        catch { return false; }
      });
      if (legacyServiceKey || patterns.some(pattern => pattern.test(content))) found.push(file);
    }
  }
}
scan('dist');
if (found.length) {
  console.error('Build rejected: secret-like values found in browser files:', found.join(', '));
  process.exit(1);
}
console.log('Browser build secret scan passed.');
