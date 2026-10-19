// Issues (or replaces) the one-time activation PIN for an email. Use it for the very first owner
// (before any admin can use the admin panel) or as a fallback. The PIN is printed once, here, in your
// own terminal; only a hash is stored. Replacing a PIN also unlocks a locked one.
// Run: set -a; . ./.env; set +a; npx -p node@22 node scripts/set-access-pin.mjs person@gmail.com [--pin 123456]
// The email must be exactly the one the person signs in with.
import { setPin, generatePin, isValidPin } from '../server/accessPins.js';

let email = '';
let typed = '';
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--pin') typed = args[++i] || '';
  else if (!email) email = args[i];
}
if (!process.env.SUPABASE_A_URL || !process.env.SUPABASE_A_SECRET_KEY) { console.error('Missing SUPABASE_A_URL / SUPABASE_A_SECRET_KEY (load .env first)'); process.exit(1); }
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { console.error('Usage: node scripts/set-access-pin.mjs person@gmail.com [--pin 123456]'); process.exit(1); }
if (typed && !isValidPin(typed)) { console.error('The PIN must be exactly 6 digits.'); process.exit(1); }

const pin = typed || generatePin();
const out = await setPin({ email, pin });
if (!out.ok) { console.error('Could not save the PIN.'); process.exit(1); }
console.log(`PIN set for ${email.trim().toLowerCase()}`);
if (!typed) console.log(`PIN: ${pin}   (shown once; give it to the person in private)`);
