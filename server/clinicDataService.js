import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CLINIC_DATA_FILE = path.join(DATA_DIR, 'clinic_data.json');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

export function loadClinicData() {
  try {
    if (!fs.existsSync(CLINIC_DATA_FILE)) {
      return null;
    }
    const raw = fs.readFileSync(CLINIC_DATA_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error reading clinic_data.json:', err);
    return null;
  }
}

export function saveClinicData(data) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    const payload = {
      ...data,
      lastSavedAt: new Date().toISOString(),
      version: '1.0'
    };

    const tempFile = `${CLINIC_DATA_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(payload, null, 2), 'utf-8');
    fs.renameSync(tempFile, CLINIC_DATA_FILE);

    // Optional rolling backup (keep last 5 backups)
    try {
      if (!fs.existsSync(BACKUPS_DIR)) {
        fs.mkdirSync(BACKUPS_DIR, { recursive: true });
      }
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupFile = path.join(BACKUPS_DIR, `clinic_data_${timestamp}.json`);
      fs.copyFileSync(CLINIC_DATA_FILE, backupFile);

      // Clean up old backups, keep last 5
      const files = fs.readdirSync(BACKUPS_DIR)
        .filter(f => f.startsWith('clinic_data_') && f.endsWith('.json'))
        .sort();
      if (files.length > 5) {
        for (let i = 0; i < files.length - 5; i++) {
          fs.unlinkSync(path.join(BACKUPS_DIR, files[i]));
        }
      }
    } catch (bErr) {
      // Ignore backup error
    }

    return { success: true, savedAt: payload.lastSavedAt };
  } catch (err) {
    console.error('Failed to save clinic_data.json:', err);
    throw err;
  }
}
