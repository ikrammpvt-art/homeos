import { isDeepStrictEqual } from 'node:util';

export function conflict(message) {
  const error = new Error(message);
  error.statusCode = 409;
  error.code = 'SAVE_CONFLICT';
  return error;
}

const object = value => value && typeof value === 'object' && !Array.isArray(value);
export function mergeChangedFields(current, incoming, base, field = 'record') {
  if (isDeepStrictEqual(incoming, base)) return current;
  if (isDeepStrictEqual(current, base) || isDeepStrictEqual(current, incoming)) return incoming;
  if (object(current) && object(incoming) && object(base)) {
    const result = { ...current };
    for (const key of Object.keys(incoming)) {
      if (['updatedAt', 'createdAt', 'clinicCode', 'clinicId'].includes(key)) continue;
      result[key] = mergeChangedFields(current[key], incoming[key], base[key], `${field}.${key}`);
    }
    return result;
  }
  throw conflict(`Another staff member changed ${field}. Reload before saving this field.`);
}

export function mergeRecords(current = [], incoming = [], base = [], label = 'record') {
  const result = new Map(current.map(record => [record.id, record]));
  const previous = new Map(base.map(record => [record.id, record]));
  for (const record of incoming) {
    if (!record.id) throw new Error(`${label} ID is required.`);
    const existing = result.get(record.id);
    if (existing && !previous.has(record.id)) throw conflict(`${label} already exists. Reload before editing it.`);
    result.set(record.id, existing ? mergeChangedFields(existing, record, previous.get(record.id), label) : record);
  }
  return [...result.values()];
}
