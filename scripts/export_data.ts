import { INITIAL_PATIENTS, INITIAL_VISITS, INITIAL_CERTIFICATES } from '../src/data/mockData';
import fs from 'fs';
import path from 'path';

const data = {
  patients: INITIAL_PATIENTS,
  visits: INITIAL_VISITS,
  certificates: INITIAL_CERTIFICATES,
  exportedAt: new Date().toISOString(),
  description: "Master offline local cache of all clinic patients, consultations, and cases"
};

const target = path.resolve(process.cwd(), 'data/clinic_data.json');
fs.writeFileSync(target, JSON.stringify(data, null, 2), 'utf-8');
console.log(`SUCCESS: Exported ${data.patients.length} patients, ${data.visits.length} visits, and ${data.certificates.length} certificates to ${target}`);
