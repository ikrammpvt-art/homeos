/**
 * HOMEOOS PRODUCTION COMPLIANCE & MULTI-TENANT TEST SUITE
 * Verifies the 5 Inviolable Laws, Security Guards, Disk Durability, and CRM Automations.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { 
  resolveClinicCode, 
  assertTenantAccess, 
  getNextAtomicPrnSync 
} from '../server/clinicDataService.js';
import { assertClinicCode } from '../server/supabaseClient.js';
import { 
  normalizePhone, 
  formatPhoneForWhatsApp, 
  formatReadableDate, 
  formatConsultationInstructions,
  scheduleConsultationSummaryQueue,
  cancelConsultationSummaryQueue,
  getQueuedConsultationSummaries
} from '../server/whatsappCloudService.js';
import { normalizePrn, normalizeName } from '../server/googleSheetsService.js';

console.log('🧪 Starting HomeoOS Automated Test Suite...\n');

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     Error: ${err.message}`);
    failed++;
  }
}

// ============================================================================
// 1. MULTI-TENANT ISOLATION TESTS
// ============================================================================
console.log('--- 1. Multi-Tenant Isolation & Guardrails ---');

runTest('Owner email maps to PEACE clinic code', () => {
  const code = resolveClinicCode('PEACE', 'ekramqureshi@gmail.com', null);
  assert.strictEqual(code, 'PEACE');
});

runTest('Non-owner doctor is denied access to PEACE and forced to their own clinic', () => {
  // Dr. Kulkarni attempting to access PEACE
  const code = resolveClinicCode('PEACE', 'dr.kulkarni.homoeo@gmail.com', null);
  assert.strictEqual(code, 'SANJEEVANI', 'Non-owner must be mapped strictly to their registered clinic');
});

runTest('assertTenantAccess throws error when non-owner attempts to bleed into PEACE', () => {
  assert.throws(() => {
    assertTenantAccess('PEACE', 'dr.kulkarni.homoeo@gmail.com', null);
  }, /Multi-Tenant Security Alert/);
});

runTest('assertClinicCode rejects missing, null, empty or GUEST codes', () => {
  assert.throws(() => assertClinicCode(''), /Multi-Tenant Violation/);
  assert.throws(() => assertClinicCode(null), /Multi-Tenant Violation/);
  assert.throws(() => assertClinicCode('GUEST'), /Multi-Tenant Violation/);
  assert.strictEqual(assertClinicCode('PEACE'), 'PEACE');
  assert.strictEqual(assertClinicCode('sanjeevani'), 'SANJEEVANI');
});

// ============================================================================
// 2. NAME FORMATTING INVIOLABLE SAFETY
// ============================================================================
console.log('\n--- 2. Name Formatting & Medical-Legal Safety ---');

runTest('Safe name formatting avoids double spaces with missing middle name', () => {
  const title = 'Mr.';
  const firstName = 'Rajesh';
  const middleName = '';
  const surname = 'Sharma';
  const formatted = [title, firstName, middleName, surname]
    .filter(Boolean)
    .map(s => String(s).trim())
    .filter(Boolean)
    .join(' ');
  
  assert.strictEqual(formatted, 'Mr. Rajesh Sharma');
  assert.ok(!formatted.includes('  '), 'Formatted name must never contain consecutive double spaces');
});

runTest('Safe name formatting handles null, undefined and trims spaces properly', () => {
  const formatted = [undefined, 'Ekram  ', null, '  Qureshi']
    .filter(Boolean)
    .map(s => String(s).trim())
    .filter(Boolean)
    .join(' ');
  
  assert.strictEqual(formatted, 'Ekram Qureshi');
});

// ============================================================================
// 3. WHATSAPP NORMALIZATION & FORMATTING
// ============================================================================
console.log('\n--- 3. WhatsApp Cloud CRM Normalizers & Synthesizer ---');

runTest('normalizePhone handles 10-digit, +91, 0-prefix, and spaced numbers', () => {
  assert.strictEqual(normalizePhone('9619433185'), '9619433185');
  assert.strictEqual(normalizePhone('+91 96194 33185'), '9619433185');
  assert.strictEqual(normalizePhone('09619433185'), '9619433185');
  assert.strictEqual(normalizePhone('919619433185'), '9619433185');
});

runTest('formatPhoneForWhatsApp adds 91 prefix required by Meta Cloud API', () => {
  assert.strictEqual(formatPhoneForWhatsApp('9619433185'), '919619433185');
  assert.strictEqual(formatPhoneForWhatsApp('919619433185'), '919619433185');
  assert.strictEqual(formatPhoneForWhatsApp('+91 96194 33185'), '919619433185');
});

runTest('formatReadableDate produces clean human dates with day of week', () => {
  const d = '2026-10-21';
  const formatted = formatReadableDate(d, true);
  assert.ok(formatted.includes('Oct 2026'));
  assert.ok(formatted.includes('Wednesday'));
});

runTest('formatConsultationInstructions merges prescriptions and custom advice with fallback', () => {
  const visitWithRx = {
    prescriptions: [
      { medicineName: 'Rhus Tox', potency: '200C', dosage: '4 pills twice daily' }
    ],
    caseHistory: {
      instructionsToFollow: 'Drink warm water only.'
    }
  };
  const instructions = formatConsultationInstructions(visitWithRx);
  assert.ok(instructions.includes('Rhus Tox 200C: 4 pills twice daily'));
  assert.ok(instructions.includes('Drink warm water only.'));

  // Classical fallback test
  const emptyVisit = { prescriptions: [], caseHistory: {} };
  const fallback = formatConsultationInstructions(emptyVisit);
  assert.ok(fallback.includes('Maintain a 20–30 min gap'));
  assert.ok(fallback.includes('Avoid raw camphor'));
});

// ============================================================================
// 4. WHATSAPP 5-MIN DELAY QUEUE DISK PERSISTENCE
// ============================================================================
console.log('\n--- 4. WhatsApp Summary Queue Disk Durability ---');

runTest('Queue scheduling writes to disk file data/whatsapp/summary_queue.json', () => {
  const testVisit = { id: 'test-v-999', date: '2026-10-12', prescriptions: [] };
  const testPatient = { id: 'test-p-999', prn: 'TEST0099', phone: '9619433185', firstName: 'Test', surname: 'Patient' };
  assert.equal(scheduleConsultationSummaryQueue({ visit: testVisit, patient: testPatient, clinicCode: 'TESTCLINIC' }).success, false);
  testPatient.age = 30;
  testPatient.consent = { version: '2026-10-12', items: { whatsapp_communication: true } };
  fs.mkdirSync('data/tenants', { recursive: true });
  fs.writeFileSync('data/tenants/testclinic.json', JSON.stringify({ patients: [testPatient], visits: [], certificates: [] }));
  process.env.PRIVACY_APPROVED_VENDORS = 'meta';
  
  const scheduleRes = scheduleConsultationSummaryQueue({
    visit: testVisit,
    patient: testPatient,
    clinicCode: 'TESTCLINIC',
    delayMs: 300000
  });

  assert.strictEqual(scheduleRes.success, true);
  
  const queueFile = path.resolve(process.cwd(), 'data/whatsapp/summary_queue.json');
  assert.ok(fs.existsSync(queueFile), 'Queue file must exist on disk');

  const content = JSON.parse(fs.readFileSync(queueFile, 'utf-8'));
  const found = content.some(item => item.queueKey === scheduleRes.queueKey);
  assert.ok(found, 'Scheduled item must be persisted in summary_queue.json');

  // Cancel and verify removal
  cancelConsultationSummaryQueue('TESTCLINIC', scheduleRes.queueKey);
  const updatedContent = JSON.parse(fs.readFileSync(queueFile, 'utf-8'));
  const stillFound = updatedContent.some(item => item.queueKey === scheduleRes.queueKey);
  assert.strictEqual(stillFound, false, 'Cancelled item must be removed from summary_queue.json');
  delete process.env.PRIVACY_APPROVED_VENDORS;
});

// ============================================================================
// 5. PRN & NAME NORMALIZATION
// ============================================================================
console.log('\n--- 5. PRN & Name Normalization ---');

runTest('normalizePrn normalizes variations into comparable canonical strings', () => {
  assert.strictEqual(normalizePrn('0042'), '42');
  assert.strictEqual(normalizePrn('PEACE2609/0042'), 'peace2609/42');
  assert.strictEqual(normalizePrn('  0005  '), '5');
});

runTest('normalizeName collapses whitespace and strips titles', () => {
  assert.strictEqual(normalizeName('Mr. Rajesh   Sharma'), 'rajesh sharma');
  assert.strictEqual(normalizeName('Dr. Ekram Qureshi'), 'ekram qureshi');
});

// ============================================================================
// SUMMARY REPORT
// ============================================================================
console.log('\n========================================');
console.log(`Test Results: ${passed} PASSED, ${failed} FAILED`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
} else {
  console.log('🎉 ALL INVARIANTS & SYSTEM GUARDRAILS PASS!\n');
}
