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
