import crypto from 'node:crypto';
import { optionalEnv } from './env.js';

/**
 * "Create my sheet": the clinic owner lets HomeoOS create and update ONE spreadsheet in their own Google Drive.
 *
 * How it works (OAuth 2.0 with PKCE):
 *  1. start: we send the owner's browser to Google with a random `state` and a PKCE challenge.
 *  2. Google shows its own consent screen. The owner signs in to Google and presses Allow.
 *  3. Google sends the browser back to our callback with a one-time `code`.
 *  4. We trade the code (plus the PKCE secret and our client secret) for tokens:
 *       - an access token (works about 1 hour) and
 *       - a refresh token (lets us get new access tokens later, until the owner removes access).
 *  5. The refresh token is encrypted with SHEETS_TOKEN_KEY before it is saved.
 *
 * Permission asked: drive.file only. HomeoOS can open the files it created and nothing else in the Drive.
 * Tokens are never logged and never sent to the browser.
 */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = ['openid', 'email', DRIVE_FILE_SCOPE];

// Tests replace Google with a pretend one.
let googleFetch = (...args) => fetch(...args);
export function setGoogleFetchForTests(fn) { googleFetch = fn || ((...args) => fetch(...args)); }

/** Thrown when Google says the owner removed HomeoOS's access (or the token is otherwise dead). */
export class GoogleAccessRemoved extends Error {
  constructor() { super('Google access was removed. Reconnect the sheet.'); this.name = 'GoogleAccessRemoved'; }
}

/** The three settings this needs. null if any is missing, so the screen can hide the button. */
export function googleDriveConfig() {
  const clientId = optionalEnv('GOOGLE_OAUTH_CLIENT_ID').trim();
  const clientSecret = optionalEnv('GOOGLE_OAUTH_CLIENT_SECRET').trim();
  const rawKey = optionalEnv('SHEETS_TOKEN_KEY');
  if (!clientId || !clientSecret || !rawKey) return null;
  const key = Buffer.from(rawKey.trim(), 'base64');
  if (key.length !== 32) return null; // must be 32 random bytes: openssl rand -base64 32
  return { clientId, clientSecret, key };
}

const b64url = buf => Buffer.from(buf).toString('base64url');
export const sha256hex = s => crypto.createHash('sha256').update(s).digest('hex');

/** A random state (sent to Google) and its hash (stored). */
export function newState() {
  const state = b64url(crypto.randomBytes(32));
  return { state, hash: sha256hex(state) };
}

/** PKCE: a secret verifier we keep, and its SHA-256 "challenge" that goes to Google. */
export function newPkce() {
  const verifier = b64url(crypto.randomBytes(48));
  return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) };
}

export function buildAuthUrl({ clientId, redirectUri, state, challenge }) {
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    access_type: 'offline', // we need a refresh token to keep the sheet up to date
    prompt: 'consent',      // always show the screen, so Google always returns a refresh token
  });
  return `${AUTH_URL}?${p}`;
}

// ---------- encryption of the refresh token (AES-256-GCM) ----------

export function encryptToken(plain, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', b64url(iv), b64url(c.getAuthTag()), b64url(body)].join('.');
}

export function decryptToken(blob, key) {
  const [v, iv, tag, body] = String(blob || '').split('.');
  if (v !== 'v1' || !iv || !tag || !body) throw new Error('bad token format');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
}

// ---------- talking to Google ----------

async function postForm(url, params) {
  const res = await googleFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

/** The email inside Google's id_token. It came straight from Google over HTTPS, so no signature check is needed. */
function emailFromIdToken(idToken) {
  try {
    const payload = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
    return payload.email_verified === false ? '' : String(payload.email || '').toLowerCase();
  } catch { return ''; }
}

/** Step 4: trade the one-time code for tokens. Returns { refreshToken, accessToken, expiresIn, scopes, email }. */
export async function exchangeCode({ cfg, code, verifier, redirectUri }) {
  const r = await postForm(TOKEN_URL, {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: redirectUri,
  });
  if (!r.ok || !r.json.access_token) throw new Error(`Google token exchange failed (${r.status})`);
  return {
    refreshToken: r.json.refresh_token || '',
    accessToken: r.json.access_token,
    expiresIn: Number(r.json.expires_in) || 3600,
    scopes: String(r.json.scope || '').split(' ').filter(Boolean),
    email: emailFromIdToken(r.json.id_token),
  };
}

// Access tokens per clinic, kept in memory for about an hour so we do not ask Google every minute.
const accessCache = new Map(); // clinicId -> { token, expires, source }
export function forgetAccessToken(clinicId) { accessCache.delete(clinicId); }

/** A working access token for a clinic in Google mode. Throws GoogleAccessRemoved if Google refuses for good. */
export async function accessTokenForClinic(clinicId, refreshTokenEnc, cfg = googleDriveConfig()) {
  if (!cfg) throw new Error('Google Drive mode is not configured on the server');
  const now = Date.now();
  const hit = accessCache.get(clinicId);
  if (hit && hit.source === refreshTokenEnc && hit.expires > now + 60_000) return hit.token;
  let refreshToken;
  try { refreshToken = decryptToken(refreshTokenEnc, cfg.key); } catch { throw new GoogleAccessRemoved(); }
  const r = await postForm(TOKEN_URL, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });
  if (!r.ok || !r.json.access_token) {
    // invalid_grant = the owner removed access, or the token expired or was replaced. Anything else (for
    // example our own client secret being wrong) is our problem, not the owner's: retry later instead.
    if (r.json?.error === 'invalid_grant') throw new GoogleAccessRemoved();
    throw new Error(`Google sign-in failed (${r.status})`);
  }
  const token = r.json.access_token;
  accessCache.set(clinicId, { token, expires: now + (Number(r.json.expires_in) || 3600) * 1000, source: refreshTokenEnc });
  return token;
}

/** Tells Google to cancel a refresh token (used on disconnect). Best effort: failure is not an error for the owner. */
export async function revokeRefreshToken(refreshTokenEnc, cfg = googleDriveConfig()) {
  if (!cfg || !refreshTokenEnc) return false;
  try {
    const token = decryptToken(refreshTokenEnc, cfg.key);
    const r = await postForm(REVOKE_URL, { token });
    return r.ok;
  } catch { return false; }
}
