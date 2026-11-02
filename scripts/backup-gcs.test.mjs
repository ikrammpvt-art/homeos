// Checks the nightly backup upload without Google: fetch is replaced by a fake.
//   node --test scripts/backup-gcs.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadToGcs, metadataToken } from './backup-gcs.mjs';

const okFetch = (calls, status = 200, size) => async (url, init) => {
  calls.push({ url, init });
  return { ok: status >= 200 && status < 300, status, json: async () => ({ bucket: 'b-1', name: 'x', size: String(size ?? init.body.length), md5Hash: 'm' }) };
};

test('uploads with no-overwrite, bearer token and raw bytes', async () => {
  const calls = [];
  const body = Buffer.from('encrypted');
  const saved = await uploadToGcs({ bucket: 'proj-homeos-backups', name: '2026-11/homeos-2026-11-02-0200.hosbk', body, fetchImpl: okFetch(calls), getToken: async () => 'tok' });
  assert.equal(calls.length, 1);
  const u = new URL(calls[0].url);
  assert.equal(u.hostname, 'storage.googleapis.com');
  assert.equal(u.searchParams.get('ifGenerationMatch'), '0');
  assert.equal(u.searchParams.get('name'), '2026-11/homeos-2026-11-02-0200.hosbk');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].init.body, body);
  assert.equal(saved.size, body.length);
});

test('refuses to replace an existing backup (412)', async () => {
  await assert.rejects(uploadToGcs({ bucket: 'bucket-1', name: 'a.hosbk', body: Buffer.from('x'), fetchImpl: okFetch([], 412), getToken: async () => 't' }), /already exists/);
});

test('fails loudly on any other refusal', async () => {
  await assert.rejects(uploadToGcs({ bucket: 'bucket-1', name: 'a.hosbk', body: Buffer.from('x'), fetchImpl: okFetch([], 403), getToken: async () => 't' }), /refused the upload \(403\)/);
});

test('fails when the stored size does not match', async () => {
  await assert.rejects(uploadToGcs({ bucket: 'bucket-1', name: 'a.hosbk', body: Buffer.from('xyz'), fetchImpl: okFetch([], 200, 1), getToken: async () => 't' }), /does not match/);
});

test('rejects empty files and unsafe names before any network call', async () => {
  const calls = [];
  const f = okFetch(calls);
  const getToken = async () => { calls.push('token'); return 't'; };
  await assert.rejects(uploadToGcs({ bucket: 'bucket-1', name: 'a.hosbk', body: Buffer.alloc(0), fetchImpl: f, getToken }), /empty/);
  await assert.rejects(uploadToGcs({ bucket: 'bucket-1', name: '../a.hosbk', body: Buffer.from('x'), fetchImpl: f, getToken }), /Bad backup file name/);
  await assert.rejects(uploadToGcs({ bucket: 'Bad Bucket', name: 'a.hosbk', body: Buffer.from('x'), fetchImpl: f, getToken }), /Bad bucket name/);
  assert.equal(calls.length, 0);
});

test('metadata token needs the Google header and a token', async () => {
  const seen = [];
  const token = await metadataToken(async (url, init) => { seen.push({ url, init }); return { ok: true, json: async () => ({ access_token: 'abc' }) }; });
  assert.equal(token, 'abc');
  assert.equal(seen[0].init.headers['Metadata-Flavor'], 'Google');
  await assert.rejects(metadataToken(async () => ({ ok: false, status: 404 })), /inside Google Cloud/);
});
