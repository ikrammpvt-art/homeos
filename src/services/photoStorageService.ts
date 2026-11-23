import { supabase } from './supabaseClient';
import { isValidPhotoPath } from '../utils/photoPath';

// Uses the shared signed-in client. The patient-photos bucket is private: a photo can be
// uploaded or viewed only by a member of the same clinic, and the first folder in its path
// must be the clinic's id (that is what the storage rules check).
//
// What we store on the patient is a short reference, "photo:<clinic_id>/<random>.jpg".
// To show it, we ask Supabase for a temporary signed link (see resolvePatientPhotoSrc).
const PHOTO_PREFIX = 'photo:';
const SIGNED_URL_SECONDS = 60 * 60;

function getSupabaseClient() {
  return supabase;
}

/**
 * Validates and normalizes photo source for rendering.
 * Supports:
 * 1. Cloud URLs: "https://.../patient-photos/..."
 * 2. Legacy Base64: "data:image/jpeg;base64,..."
 * 3. Relative or local object URLs: "blob:...", "/uploads/..."
 */
export function getPatientPhotoSrc(photoUrl?: string | null): string | null {
  if (!photoUrl || typeof photoUrl !== 'string') return null;
  const trimmed = photoUrl.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return null;
}

/**
 * Converts a Base64 data URL into a binary Blob
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const arr = dataUrl.split(',');
  const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

/**
 * Compresses an image (Blob, File, or Base64 string) to 400x400 JPEG at 82% quality.
 * Reduces 2MB+ uncompressed webcam data to ~25KB lightweight binary.
 */
export function compressImage(
  source: Blob | File | string,
  maxWidth = 400,
  maxHeight = 400,
  quality = 0.82
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const cleanUp = (objectUrl?: string) => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };

    let objectUrlToRevoke: string | undefined;

    img.onload = () => {
      try {
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanUp(objectUrlToRevoke);
          resolve(source instanceof Blob ? source : dataUrlToBlob(source as string));
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          blob => {
            cleanUp(objectUrlToRevoke);
            if (blob) {
              resolve(blob);
            } else {
              resolve(source instanceof Blob ? source : dataUrlToBlob(source as string));
            }
          },
          'image/jpeg',
          quality
        );
      } catch (err) {
        cleanUp(objectUrlToRevoke);
        reject(err);
      }
    };

    img.onerror = err => {
      cleanUp(objectUrlToRevoke);
      reject(err);
    };

    if (typeof source === 'string') {
      img.src = source;
    } else {
      objectUrlToRevoke = URL.createObjectURL(source);
      img.src = objectUrlToRevoke;
    }
  });
}

/**
 * Converts a Blob to a compact Data URL for offline fallback
 */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * Uploads a patient photo to the private Supabase Storage bucket `patient-photos`.
 * Path: `<clinic_id>/<random uuid>.jpg`. A fresh name on every upload means a retake never
 * shows the old picture from a cache. Returns "photo:<path>".
 *
 * If the upload fails or is slow (2.5 s by default), the compressed picture is returned as a
 * small data URL instead, so registering a patient is never blocked by a photo.
 */
export async function uploadPatientPhoto(
  source: Blob | File | string,
  clinicId: string,
  timeoutMs = 2500
): Promise<string> {
  // 1. Compress the image to a lightweight 400x400 JPEG (~25KB)
  let compressedBlob: Blob;
  try {
    compressedBlob = await compressImage(source, 400, 400, 0.82);
  } catch {
    compressedBlob = source instanceof Blob ? source : dataUrlToBlob(source as string);
  }

  const client = getSupabaseClient();
  if (!client || !clinicId) {
    return blobToDataUrl(compressedBlob);
  }

  const storagePath = `${clinicId}/${crypto.randomUUID()}.jpg`;
  if (!isValidPhotoPath(storagePath)) return blobToDataUrl(compressedBlob);

  try {
    const uploadPromise = client.storage
      .from('patient-photos')
      .upload(storagePath, compressedBlob, { contentType: 'image/jpeg' });

    const timeoutPromise = new Promise<{ data: null; error: Error }>((_, reject) =>
      setTimeout(() => reject(new Error('Photo upload timed out')), timeoutMs)
    );

    const { error } = await Promise.race([uploadPromise, timeoutPromise]);
    if (error) {
      console.warn('[PhotoStorage] Upload error, using compressed local fallback:', error.message);
      return blobToDataUrl(compressedBlob);
    }
    return `${PHOTO_PREFIX}${storagePath}`;
  } catch (err: any) {
    console.warn('[PhotoStorage] Upload exception, using compressed local fallback:', err.message);
    return blobToDataUrl(compressedBlob);
  }
}

const signedUrlCache = new Map<string, { url: string; expires: number }>();

/** Forget every signed photo link. Called on sign-out and when the signed-in person changes. */
export function clearPatientPhotoCache() {
  signedUrlCache.clear();
}

/**
 * Turns whatever is stored on a patient into something an <img> can show.
 * "photo:<path>" references get a temporary signed link (kept for 50 minutes so scrolling a
 * list does not ask Supabase again and again). Older values (https, data:, blob:) pass through.
 */
export async function resolvePatientPhotoSrc(photoUrl?: string | null): Promise<string | null> {
  if (!photoUrl || typeof photoUrl !== 'string') return null;
  if (!photoUrl.startsWith(PHOTO_PREFIX)) return getPatientPhotoSrc(photoUrl);
  const path = photoUrl.slice(PHOTO_PREFIX.length);
  // Never sign a path that is not exactly "<clinic uuid>/<photo uuid>.<image>".
  if (!isValidPhotoPath(path)) return null;
  const hit = signedUrlCache.get(path);
  if (hit && hit.expires > Date.now()) return hit.url;
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.storage.from('patient-photos').createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) return null;
  signedUrlCache.set(path, { url: data.signedUrl, expires: Date.now() + (SIGNED_URL_SECONDS - 600) * 1000 });
  return data.signedUrl;
}
