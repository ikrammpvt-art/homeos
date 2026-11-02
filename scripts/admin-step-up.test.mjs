// Checks the admin authenticator-code rules (server/adminStepUp.js) without any network.
//   node --test scripts/admin-step-up.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAdminStepUp, stepUpState, FRESH_CODE_SECONDS } from '../server/adminStepUp.js';

const NOW = Date.UTC(2026, 10, 2, 10, 0, 0);
const token = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const req = (claims, method = 'GET') => ({ method, headers: claims === null ? {} : { authorization: `Bearer ${typeof claims === 'string' ? claims : token(claims)}` } });
function run(r, path) {
  let answer = null;
  const ok = checkAdminStepUp(r, path, (status, body) => { answer = { status, body }; }, NOW);
  return { ok, answer };
}
const fresh = NOW / 1000 - 30;
const stale = NOW / 1000 - FRESH_CODE_SECONDS - 1;

test('/api/admin/me is always reachable, so the app can ask for a code', () => {
  assert.equal(run(req({ aal: 'aal1' }), '/api/admin/me').ok, true);
  assert.equal(run(req(null), '/api/admin/me').ok, true);
});

test('admin routes refuse sessions not confirmed with a code', () => {
  for (const r of [req({ aal: 'aal1' }), req({}), req(null), req('not-a-jwt'), req('a.%%%.b'), req({ aal: 'AAL2' })]) {
    const { ok, answer } = run(r, '/api/admin/clinics');
    assert.equal(ok, false);
    assert.equal(answer.status, 403);
    assert.equal(answer.body.error, 'MFA_REQUIRED');
  }
});

test('a confirmed session may read admin pages', () => {
  assert.equal(run(req({ aal: 'aal2', amr: [{ method: 'totp', timestamp: stale }] }), '/api/admin/clinics').ok, true);
  assert.equal(run(req({ aal: 'aal2', amr: [{ method: 'totp', timestamp: stale }] }, 'POST'), '/api/admin/patient-search').ok, true);
});

test('risky actions need a code from the last few minutes', () => {
  for (const path of ['/api/admin/admins', '/api/admin/admins/remove', '/api/admin/people/suspend', '/api/admin/people/remove', '/api/admin/clinics/wipe']) {
    const old = run(req({ aal: 'aal2', amr: [{ method: 'totp', timestamp: stale }, { method: 'oauth', timestamp: fresh }] }, 'POST'), path);
    assert.equal(old.ok, false, path);
    assert.equal(old.answer.body.error, 'STEP_UP_REQUIRED');
    assert.equal(run(req({ aal: 'aal2', amr: [{ method: 'totp', timestamp: stale }, { method: 'totp', timestamp: fresh }] }, 'POST'), path).ok, true, path);
  }
});

test('reading the admin list is not a risky action', () => {
  assert.equal(run(req({ aal: 'aal2', amr: [{ method: 'totp', timestamp: stale }] }, 'GET'), '/api/admin/admins').ok, true);
});

test('stepUpState ignores junk amr entries', () => {
  assert.deepEqual(stepUpState(req({ aal: 'aal2', amr: [null, { method: 'totp', timestamp: 'x' }, { method: 'totp', timestamp: 5 }] })), { aal: 'aal2', codeAt: 5 });
});
