// Uploads one encrypted backup file to a Google Cloud Storage bucket, from inside Google Cloud
// (the nightly Cloud Run job). No extra package: the access token comes from Google's metadata server,
// which only answers inside Google Cloud, and the upload is one HTTPS request.
//
// The upload can only ADD a file: ifGenerationMatch=0 makes Google refuse it if the name already exists,
// so a run can never replace an older backup. The job's identity may create files and nothing else
// (no read, no delete), and the bucket keeps every file for its retention period.

const METADATA_TOKEN_URL = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
const BUCKET_NAME = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;
const OBJECT_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,250}$/;

export async function metadataToken(fetchImpl = fetch) {
  const res = await fetchImpl(METADATA_TOKEN_URL, { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Google metadata server answered ${res.status} (is this running inside Google Cloud?)`);
  const body = await res.json();
  if (!body?.access_token) throw new Error('Google metadata server gave no access token');
  return body.access_token;
}

export async function uploadToGcs({ bucket, name, body, fetchImpl = fetch, getToken = () => metadataToken(fetchImpl) }) {
  if (!BUCKET_NAME.test(bucket || '')) throw new Error('Bad bucket name');
  if (!OBJECT_NAME.test(name || '') || name.includes('..')) throw new Error('Bad backup file name');
  if (!Buffer.isBuffer(body) || body.length === 0) throw new Error('Backup file is empty; nothing uploaded');
  const token = await getToken();
  const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o`
    + `?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(name)}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
    body,
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (res.status === 412) throw new Error(`A backup named ${name} already exists; it was not replaced`);
  if (!res.ok) throw new Error(`Cloud Storage refused the upload (${res.status})`);
  const saved = await res.json();
  if (String(saved.size) !== String(body.length)) throw new Error(`Uploaded size ${saved.size} does not match ${body.length}`);
  return { bucket: saved.bucket, name: saved.name, size: Number(saved.size), md5: saved.md5Hash };
}
