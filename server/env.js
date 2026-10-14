/**
 * Reads secrets from the environment only. Nothing here has a default value,
 * so a missing secret fails loudly instead of silently using a leaked one.
 */
export function requireEnv(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function optionalEnv(name) {
  const value = process.env[name];
  return value && String(value).trim() ? value : '';
}

/**
 * Google service-account credentials from GOOGLE_SERVICE_ACCOUNT_JSON.
 * Accepts raw JSON or base64-encoded JSON. Parsed on first use, then cached.
 */
let cachedServiceAccount = null;
export function getGoogleServiceAccount() {
  if (cachedServiceAccount) return cachedServiceAccount;
  const raw = requireEnv('GOOGLE_SERVICE_ACCOUNT_JSON').trim();
  const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  const account = JSON.parse(json);
  if (!account.client_email || !account.private_key) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON must contain client_email and private_key');
  }
  account.private_key = account.private_key.replace(/\\n/g, '\n');
  cachedServiceAccount = account;
  return account;
}
