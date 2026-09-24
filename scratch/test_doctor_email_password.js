// Verification test for Doctor Email + Password Login (e.g. ponam@gmail.com)
import assert from 'assert';
import { getClinics, registerOrUpdateDoctor } from '../server/clinicDataService.js';

async function testDoctorEmailPassword() {
  console.log('Testing Doctor Email & Password Registration and Login...\n');

  const testDoctorEmail = 'ponam@gmail.com';
  const testDoctorPassword = 'PonamSecurePass123!';

  // 1. Register or update doctor clinic on the fly
  const clinic = registerOrUpdateDoctor(testDoctorEmail, testDoctorPassword, 'Dr. Ponam', 'Ponam Homeo Clinic');
  assert(clinic, 'Doctor clinic should be created/updated');
  assert.strictEqual(clinic.email, testDoctorEmail);
  assert.strictEqual(clinic.doctorPassword, testDoctorPassword);
  console.log('✅ [PASS] Created Doctor clinic for ponam@gmail.com with custom password');

  // 2. Verify clinics list includes ponam@gmail.com
  const allClinics = getClinics();
  const found = allClinics.find(c => c.email === testDoctorEmail);
  assert(found, 'ponam@gmail.com clinic must exist in clinic roster');
  assert.strictEqual(found.doctorPassword, testDoctorPassword);
  console.log('✅ [PASS] Retrieved ponam@gmail.com from clinic database with password verified');

  // 3. Test receptionist credentials auto-generated for the doctor
  assert(found.receptionLoginId, 'Default receptionist login ID should be auto-generated');
  assert(found.receptionPassword, 'Default receptionist password should be auto-generated');
  console.log(`✅ [PASS] Auto-generated staff login for new clinic: ${found.receptionLoginId} / ${found.receptionPassword}`);

  console.log('\n========================================================');
  console.log('DOCTOR EMAIL & PASSWORD TESTS PASSED! (3/3)');
  console.log('========================================================\n');
}

testDoctorEmailPassword().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
