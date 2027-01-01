/**
 * Security headers for pages and files served by this server. The same policy is written in
 * public/_headers for Cloudflare Pages; scripts/auth-gate-check.mjs fails if the two differ.
 *
 * Content-Security-Policy tells the browser which places the page may load code, styles, images
 * and data from. If an attacker ever injects a script tag, the browser refuses to run it.
 */
// Where the browser may send requests besides this site: Supabase, and our own server on Cloud Run.
// If the server moves to another address, change it here AND in public/_headers (a test compares them).
export const API_ORIGIN = 'https://homeos-api-248454507300.asia-south1.run.app';
export const SUPABASE_ORIGIN = 'https://unnoncqkjzyzkfvrwlfs.supabase.co';
export const SUPABASE_WS_ORIGIN = 'wss://unnoncqkjzyzkfvrwlfs.supabase.co';

export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  `img-src 'self' data: blob: ${SUPABASE_ORIGIN} https://lh3.googleusercontent.com`,
  "media-src 'self' blob:",
  `connect-src 'self' ${SUPABASE_ORIGIN} ${SUPABASE_WS_ORIGIN} ${API_ORIGIN}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export function securityHeaders() {
  return {
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
}
