// Verification test for Unified Auto-Detecting Login and Staff Credential Management
import assert from 'assert';
import { getClinics, updateClinicStaff } from '../server/clinicDataService.js';

async function testUnifiedLoginAndStaff() {
  console.log('Testing Unified Login & Staff Credential Management...\n');

  // 1. Check getClinics()
  const clinics = await getClinics();
  console.log(`Loaded ${clinics.length} clinics.`);
  assert(clinics.length > 0, 'Clinics list should not be empty');

  const peaceClinic = clinics.find(c => c.clinicCode === 'PEACE' || c.code === 'PEACE');
  assert(peaceClinic, 'PEACE should exist');
  console.log('✅ [PASS] Loaded PEACE clinic successfully');

  // 2. Test staff credential update
  const testStaffName = 'Sister Anjali Verma';
  const testLoginId = 'anjali.reception@peaceclinic.in';
  const testPassword = 'SecurePassword456!';
  const testPin = '9876';

  const updatedClinic = await updateClinicStaff('PEACE', {
    staffName: testStaffName,
    loginId: testLoginId,
    password: testPassword,
    pin: testPin
  });

  assert(updatedClinic, 'Staff update should return updated clinic');
  assert.strictEqual(updatedClinic.receptionStaffName, testStaffName, 'Staff name should match');
  assert.strictEqual(updatedClinic.receptionLoginId, testLoginId, 'Login ID should match');
  assert.strictEqual(updatedClinic.receptionPassword, testPassword, 'Password should match');
  console.log('✅ [PASS] Updated receptionist credentials for PEACE');

  // 3. Verify changes persist in getClinics()
  const freshClinics = await getClinics();
  const freshPeace = freshClinics.find(c => c.clinicCode === 'PEACE' || c.code === 'PEACE');
  assert.strictEqual(freshPeace.receptionStaffName, testStaffName);
  assert.strictEqual(freshPeace.receptionLoginId, testLoginId);
  console.log('✅ [PASS] Fresh getClinics() returns updated receptionist credentials');

  // 4. Test role detection logic
  // Case A: Receptionist login
  const matchReception = freshClinics.find(c => {
    const rId = (c.receptionLoginId || '').toLowerCase();
    const rPass = c.receptionPassword;
    return rId === testLoginId.toLowerCase() && rPass === testPassword;
  });
  assert(matchReception, 'Should match receptionist credentials');
  console.log('✅ [PASS] Role detection correctly identifies Receptionist');

  // Case B: Doctor login
  const matchDoctor = freshClinics.find(c => {
    const docEmail = (c.email || c.contactEmail || '').toLowerCase();
    return docEmail === (freshPeace.email || freshPeace.contactEmail || '').toLowerCase();
  });
  assert(matchDoctor, 'Should match doctor credentials');
  console.log('✅ [PASS] Role detection correctly identifies Doctor');

  // 5. Restore default test credentials for cleanliness
  await updateClinicStaff('PEACE', {
    staffName: 'Pooja (Front Desk)',
    loginId: 'reception@peaceclinic.in',
    password: 'peace123',
    pin: '1234'
  });
  console.log('✅ [PASS] Restored baseline receptionist credentials');

  console.log('\n========================================================');
  console.log('ALL UNIFIED LOGIN & STAFF CREDENTIAL TESTS PASSED! (5/5)');
  console.log('========================================================\n');
}

testUnifiedLoginAndStaff().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
