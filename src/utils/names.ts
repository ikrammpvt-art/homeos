import type { Gender } from '../types';

interface NameParts {
  title?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  surname?: string | null;
}

/**
 * The one way to build a patient's full name (Law 4). Empty parts are skipped, so a missing middle
 * name never leaves a double space ("Mr. ekram  qres").
 */
export function formatFullName(p: NameParts, opts: { withTitle?: boolean } = {}): string {
  const withTitle = opts.withTitle ?? true;
  return [withTitle ? p.title : '', p.firstName, p.middleName, p.surname]
    .filter(Boolean)
    .map(s => String(s).trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * Keeps the title in step with the sex chosen on the registration form. It only changes a title that
 * belongs to the other sex ("Mr." for a woman); neutral titles (Dr., Baby) and a matching title stay.
 */
export function titleForGender(gender: Gender, current: string): string {
  if (gender === 'Female' && (current === 'Mr.' || current === 'Master')) return 'Mrs.';
  if (gender === 'Male' && (current === 'Mrs.' || current === 'Miss')) return 'Mr.';
  return current;
}
