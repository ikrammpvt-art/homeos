import { createClient } from '@supabase/supabase-js';

// Read client-safe Supabase credentials
const supabaseUrl = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_SUPABASE_URL : '') || '';
const supabaseAnonKey = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_SUPABASE_ANON_KEY : '') || '';

let supabaseInstance: any = null;

function getSupabaseClient() {
  if (!supabaseUrl || !supabaseAnonKey || !supabaseUrl.startsWith('https://')) {
    return null;
  }
  if (!supabaseInstance) {
    try {
      supabaseInstance = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    } catch (err) {
      console.warn('[PhotoStorage] Could not initialize Supabase client:', err);
      return null;
    }
  }
  return supabaseInstance;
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
 * Uploads a patient photo to Supabase Storage bucket `patient-photos`.
 * Path format: `patient-photos/${clinicCode}/${cleanPrn}.jpg`
 *
 * Guarantees:
 * - Strict multi-tenant isolation by clinicCode
 * - In-place upsert (overwrites on retake)
 * - Fast 2.5-second timeout with graceful compressed fallback if Supabase is offline/paused
 * - Returns a clean public CDN URL (or compact compressed data URL if offline)
 */
export async function uploadPatientPhoto(
  source: Blob | File | string,
  clinicCode: string,
  prn: string,
  timeoutMs = 2500
): Promise<string> {
  const cleanClinicCode = (clinicCode || 'PEACE').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const cleanPrn = (prn || 'TEMP').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || '0001';

  // 1. Compress the image to a lightweight 400x400 JPEG (~25KB)
  let compressedBlob: Blob;
  try {
    compressedBlob = await compressImage(source, 400, 400, 0.82);
  } catch {
    compressedBlob = source instanceof Blob ? source : dataUrlToBlob(source as string);
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    console.info('[PhotoStorage] Supabase not configured, using compressed local fallback.');
    return blobToDataUrl(compressedBlob);
  }

  const storagePath = `${cleanClinicCode}/${cleanPrn}.jpg`;

  try {
    // 2. Upload to Supabase Storage with strict timeout
    const uploadPromise = supabase.storage
      .from('patient-photos')
      .upload(storagePath, compressedBlob, {
        contentType: 'image/jpeg',
        upsert: true,
      });

    const timeoutPromise = new Promise<{ data: null; error: Error }>((_, reject) =>
      setTimeout(() => reject(new Error('Supabase Storage upload timed out')), timeoutMs)
    );

    const { error } = await Promise.race([uploadPromise, timeoutPromise]);

    if (error) {
      console.warn('[PhotoStorage] Upload error, using compressed local fallback:', error.message);
      return blobToDataUrl(compressedBlob);
    }

    // 3. Return clean permanent public CDN URL
    const { data: publicUrlData } = supabase.storage
      .from('patient-photos')
      .getPublicUrl(storagePath);

    if (publicUrlData?.publicUrl) {
      // Add a timestamp query param to bust browser cache on photo re-takes
      return `${publicUrlData.publicUrl}?t=${Date.now()}`;
    }

    return blobToDataUrl(compressedBlob);
  } catch (err: any) {
    console.warn('[PhotoStorage] Upload exception, using compressed local fallback:', err.message);
    return blobToDataUrl(compressedBlob);
  }
}
