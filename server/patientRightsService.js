import { CLINICAL_DATA_DIR } from './dataPaths.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const directory = () => path.join(CLINICAL_DATA_DIR, 'privacy_requests');
const fileFor = code => {
  if (!/^[A-Z0-9_-]{2,32}$/.test(code)) throw new Error('Invalid clinic code.');
  return path.join(directory(), `${code.toLowerCase()}.json`);
};
const limits = new Map();
export function acceptRightsRequest(input, source) {
  const now = Date.now();
  const key = crypto.createHash('sha256').update(String(source)).digest('hex');
  const recent = (limits.get(key) || []).filter(time => now - time < 3600000);
  if (recent.length >= 5) throw Object.assign(new Error('Too many requests. Please try again later.'), { statusCode: 429 });
  if (limits.size > 10000) limits.clear();
  limits.set(key, [...recent, now]);
  const clinicCode = String(input.clinicCode || '').trim().toUpperCase();
  const contact = String(input.contact || '').trim();
  const type = String(input.type || '');
  if (!['access', 'correction', 'erasure', 'withdrawal', 'grievance'].includes(type) || contact.length < 5 || contact.length > 200) {
    throw new Error('Choose a request type and provide contact details.');
  }
  const requests = listRightsRequests(clinicCode);
  if (requests.filter(request => request.status === 'pending').length >= 1000) throw new Error('Clinic request queue is full. Contact the clinic directly.');
  const request = { id: crypto.randomUUID(), clinicCode, contact, type, details: String(input.details || '').trim().slice(0, 2000),
    receivedAt: new Date().toISOString(), status: 'pending' };
  write(clinicCode, [...requests, request]);
  return { receipt: request.id };
}
export function listRightsRequests(code) {
  const file = fileFor(code);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
}
function write(code, requests) {
  fs.mkdirSync(directory(), { recursive: true, mode: 0o700 });
  const file = fileFor(code);
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(requests), { mode: 0o600 });
  fs.renameSync(temp, file);
}
export function resolveRightsRequest(code, input, actor) {
  const requests = listRightsRequests(code);
  const request = requests.find(item => item.id === input.id);
  if (!request) throw new Error('Request not found in this clinic.');
  if (request.status !== 'pending') throw new Error('This request has already been closed.');
  if (!['completed', 'declined'].includes(input.status) || input.identityChecked !== true || !String(input.outcome || '').trim()) {
    throw new Error('Verify identity and record the actual outcome before closing the request.');
  }
  request.status = input.status;
  request.outcome = String(input.outcome).trim().slice(0, 2000);
  request.identityChecked = true;
  request.closedAt = new Date().toISOString();
  request.closedBy = actor.email;
  write(code, requests);
  return request;
}
