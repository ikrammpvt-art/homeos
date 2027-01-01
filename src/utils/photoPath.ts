/**
 * A patient photo is stored as `photo:<clinic uuid>/<photo uuid>.<extension>`. The path is only
 * ever built by the app, but an old or tampered patient record could contain something else.
 * Validate the shape before asking Storage to sign or accept it.
 */
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PHOTO_PATH_RE = new RegExp(`^${UUID}/${UUID}\\.(?:jpe?g|png|webp)$`, 'i');

export function isValidPhotoPath(path: unknown): path is string {
  return typeof path === 'string' && PHOTO_PATH_RE.test(path);
}

const SAFE_DATA_PHOTO_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;

/**
 * Only allow photo sources the app itself creates: a local blob preview, a same-origin path,
 * a compact base64 image, or a URL on the configured Supabase project. A patient record written
 * by someone else cannot make the browser load a tracker image from an arbitrary host.
 */
export function safePatientPhotoSrc(value: unknown, supabaseOrigin?: string): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('blob:')) return trimmed;
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(trimmed)) return null;
    return trimmed;
  }
  if (SAFE_DATA_PHOTO_RE.test(trimmed)) return trimmed;
  if (trimmed.startsWith('https://') && supabaseOrigin) {
    try {
      const url = new URL(trimmed);
      const allowed = new URL(supabaseOrigin);
      if (allowed.protocol === 'https:' && url.origin === allowed.origin) return trimmed;
    } catch {
      return null;
    }
  }
  return null;
}
