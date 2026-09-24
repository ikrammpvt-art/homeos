import { signToken, verifyToken } from '../server/tokenService.js';
import { getRateLimitStatus, recordFailedAttempt, recordSuccessfulAttempt } from '../server/rateLimiter.js';
import { getAuditLogs, appendAuditLog } from '../server/auditService.js';

console.log('========================================================');
console.log('🩺 MEDICAL SECURITY & COMPLIANCE VERIFICATION TEST SUITE');
console.log('========================================================\n');

let passed = 0;
let total = 0;

function assert(condition, name) {
  total++;
  if (condition) {
    console.log(`✅ [PASS] ${name}`);
    passed++;
  } else {
    console.error(`❌ [FAIL] ${name}`);
  }
}

// 1. Cryptographic JWT Signing & Verification
console.log('--- 1. Cryptographic JWT Token Engine ---');
const docToken = signToken({
  userId: 'doc-101',
  name: 'Dr. Ekram Qureshi',
  role: 'doctor',
  clinicId: 'clinic-default-1',
  clinicCode: 'PEACE'
}, 86400);

assert(typeof docToken === 'string' && docToken.split('.').length === 3, 'Issues standard 3-segment JWT');

const verifiedDoc = verifyToken(docToken);
assert(verifiedDoc.valid && verifiedDoc.payload?.role === 'doctor' && verifiedDoc.payload?.clinicCode === 'PEACE', 'Verifies signature and decodes payload correctly');

// Simulate DevTools Tampering (change payload without valid server secret key)
const parts = docToken.split('.');
const tamperedPayload = Buffer.from(JSON.stringify({ ...verifiedDoc.payload, role: 'doctor_superadmin' })).toString('base64url');
const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
const tamperedResult = verifyToken(tamperedToken);
assert(!tamperedResult.valid, 'Detects DevTools payload tampering and rejects with invalid signature');

// 2. Role Boundaries (Receptionist vs Doctor)
console.log('\n--- 2. Receptionist vs Doctor Token Clearance ---');
const recToken = signToken({
  userId: 'rec-202',
  name: 'Pooja',
  role: 'receptionist',
  clinicId: 'clinic-default-1',
  clinicCode: 'PEACE'
}, 43200);

const verifiedRec = verifyToken(recToken);
assert(verifiedRec.valid && verifiedRec.payload?.role === 'receptionist', 'Issues 12h receptionist token with strict role');
assert(verifiedRec.payload?.role !== verifiedDoc.payload?.role, 'Strict cryptographic distinction between doctor and receptionist roles');

// 3. Brute-Force Rate Limiting (5 Attempts Lockout)
console.log('\n--- 3. Brute-Force Staff PIN Rate Limiter ---');
const mockReq = { headers: {}, socket: { remoteAddress: '192.168.1.50' } };
const clinicCode = 'RATE_TEST_CLINIC';

// Clear any prior state
recordSuccessfulAttempt(mockReq, clinicCode);

let status = getRateLimitStatus(mockReq, clinicCode);
assert(!status.isLocked && status.attemptsRemaining === 5, 'Fresh session starts with 5 attempts');

// Simulate 4 failed attempts
for (let i = 1; i <= 4; i++) {
  const attemptRes = recordFailedAttempt(mockReq, clinicCode);
  assert(!attemptRes.isLocked && attemptRes.attemptsRemaining === 5 - i, `Failed attempt ${i} records correctly (${5 - i} remaining)`);
}

// 5th failed attempt -> Must trigger lockout
const lockoutRes = recordFailedAttempt(mockReq, clinicCode);
assert(lockoutRes.isLocked && lockoutRes.remainingSeconds > 290, '5th failed attempt triggers 5-minute (300s) lockout');

// 6th attempt while locked -> Must remain locked
const checkStatus = getRateLimitStatus(mockReq, clinicCode);
assert(checkStatus.isLocked && checkStatus.remainingSeconds > 0, 'Subsequent attempts are blocked while locked out');

// Successful reset
recordSuccessfulAttempt(mockReq, clinicCode);
const resetStatus = getRateLimitStatus(mockReq, clinicCode);
assert(!resetStatus.isLocked && resetStatus.attemptsRemaining === 5, 'Successful login resets rate limiter');

// 4. Medical Audit Trail Logging & Multi-Tenant Query
console.log('\n--- 4. Medical Legal Audit Trail ---');
const auditEntry = appendAuditLog({
  actorName: 'Pooja (Front Desk)',
  role: 'receptionist',
  clinicCode: 'PEACE',
  action: 'PATIENT_REGISTERED',
  details: 'Automated test patient registered PRN PEACE2609/00099',
  prn: 'PEACE2609/00099',
  patientName: 'Test Patient',
  severity: 'info'
});

assert(auditEntry && auditEntry.id && auditEntry.timeFormatted, 'Appends timestamped audit record to immutable ledger');

const peaceLogs = getAuditLogs('PEACE', 20);
assert(peaceLogs.some(l => l.prn === 'PEACE2609/00099'), 'Retrieves clinic-scoped audit records correctly');

const sanjeevaniLogs = getAuditLogs('SANJEEVANI', 20);
assert(!sanjeevaniLogs.some(l => l.prn === 'PEACE2609/00099'), 'Multi-tenant isolation: Sanjeevani clinic cannot see Peace audit events');

console.log('\n========================================================');
console.log(`TEST RESULTS: ${passed}/${total} PASSED (${Math.round((passed / total) * 100)}%)`);
console.log('========================================================');
