import path from 'node:path';

export const CLINICAL_DATA_DIR = path.resolve(process.env.HOMEO_DATA_DIR || path.join(process.cwd(), 'data'));
