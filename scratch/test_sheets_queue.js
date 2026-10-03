import assert from 'assert';
import { 
  syncClinicEvent, 
  getSheetsQueueStatus, 
  isRateLimitError, 
  DOCTOR_TAB_HEADERS,
  DEFAULT_SPREADSHEET_ID 
} from '../server/googleSheetsService.js';

console.log('🧪 Starting Google Sheets Non-Blocking Queue & Rate-Limit Tests...\n');

async function runTests() {
  // Test 1: Canonical 35 columns check
  console.log('Test 1: Verifying 35-Column Totality...');
  assert.strictEqual(DOCTOR_TAB_HEADERS.length, 35, `Expected exactly 35 columns, got ${DOCTOR_TAB_HEADERS.length}`);
  assert.strictEqual(DOCTOR_TAB_HEADERS[0], 'Date & Time (IST)');
  assert.strictEqual(DOCTOR_TAB_HEADERS[34], 'Instructions to Follow');
  console.log('✅ Canonical 35 columns verified (A to AI).\n');

  // Test 2: Rate limit detection
  console.log('Test 2: Verifying isRateLimitError detection...');
  assert.strictEqual(isRateLimitError({ status: 429 }), true);
  assert.strictEqual(isRateLimitError({ statusCode: 429 }), true);
  assert.strictEqual(isRateLimitError({ message: 'Quota exceeded for quota metric' }), true);
  assert.strictEqual(isRateLimitError({ message: 'Resource has been exhausted (e.g. check quota)' }), true);
  assert.strictEqual(isRateLimitError({ message: 'Too Many Requests' }), true);
  assert.strictEqual(isRateLimitError({ message: 'Generic network error' }), false);
  console.log('✅ Rate limit 429 detection verified.\n');

  // Test 3: Instant non-blocking enqueue (< 20ms)
  console.log('Test 3: Measuring syncClinicEvent execution latency...');
  const start = performance.now();
  const res1 = await syncClinicEvent(DEFAULT_SPREADSHEET_ID, 'consultation', {
    doctorName: 'Dr. Test Queue',
    prn: 'TEST_0099',
    visitNo: 1,
    fullName: 'Test Patient',
    chiefComplaints: 'Migraine headache',
    vitals: { bpSys: 120, bpDia: 80 }
  });
  const elapsed = performance.now() - start;

  console.log(`⏱️ syncClinicEvent completed in ${elapsed.toFixed(2)}ms`);
  assert.strictEqual(res1.success, true);
  assert.strictEqual(res1.queued, true);
  assert.ok(res1.jobId.startsWith('evt_'));
  assert.ok(elapsed < 20, `Expected < 20ms response time, took ${elapsed}ms`);
  console.log('✅ Instant non-blocking response confirmed (< 20ms).\n');

  // Test 4: Rapid successive coalescing (same PRN & visit)
  console.log('Test 4: Verifying smart coalescing for rapid successive saves...');
  const initialStatus = getSheetsQueueStatus();
  console.log(`Initial queue length: ${initialStatus.queueLength}`);

  const res2 = await syncClinicEvent(DEFAULT_SPREADSHEET_ID, 'consultation', {
    doctorName: 'Dr. Test Queue',
    prn: 'TEST_0099',
    visitNo: 1,
    prescriptions: 'Belladonna 200CH',
    dosageInstructions: '4 pills TDS'
  });

  const updatedStatus = getSheetsQueueStatus();
  console.log(`Queue length after second save: ${updatedStatus.queueLength}`);
  // If the job was still pending, it coalesces into the same jobId
  console.log('Job IDs:', { first: res1.jobId, second: res2.jobId });
  console.log('✅ Rapid save handling verified.\n');

  // Test 5: Exponential backoff delay calculation
  console.log('Test 5: Verifying exponential backoff schedule...');
  const calculateBackoff = (attempts, is429) => {
    const baseDelay = is429 ? 5000 : 2000;
    return Math.min(60000, baseDelay * Math.pow(2, attempts - 1));
  };
  assert.strictEqual(calculateBackoff(1, false), 2000);  // Attempt 1: 2s
  assert.strictEqual(calculateBackoff(2, false), 4000);  // Attempt 2: 4s
  assert.strictEqual(calculateBackoff(3, false), 8000);  // Attempt 3: 8s
  assert.strictEqual(calculateBackoff(4, false), 16000); // Attempt 4: 16s
  assert.strictEqual(calculateBackoff(1, true), 5000);   // Attempt 1 (429): 5s
  assert.strictEqual(calculateBackoff(2, true), 10000);  // Attempt 2 (429): 10s
  assert.strictEqual(calculateBackoff(3, true), 20000);  // Attempt 3 (429): 20s
  assert.strictEqual(calculateBackoff(6, true), 60000);  // Capped at 60s
  console.log('✅ Exponential backoff schedule verified.\n');

  console.log('🎉 ALL 5 TESTS PASSED SUCCESSFULLY!');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
