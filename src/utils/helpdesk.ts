export type TicketStatus = 'open' | 'waiting_on_clinic' | 'solved' | 'closed';
export type TicketCategory = 'question' | 'problem' | 'billing' | 'idea' | 'other';

export const SUBJECT_MIN = 3;
export const SUBJECT_MAX = 120;
export const BODY_MAX = 5000;

export const TICKET_CATEGORIES: { value: TicketCategory; label: string }[] = [
  { value: 'problem', label: 'Something is not working' },
  { value: 'question', label: 'A question about using HomeOS' },
  { value: 'billing', label: 'Billing or plan' },
  { value: 'idea', label: 'An idea or request' },
  { value: 'other', label: 'Something else' },
];

export const STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  waiting_on_clinic: 'Waiting for you',
  solved: 'Solved',
  closed: 'Closed',
};

export const PRIVACY_WARNING =
  'Do not put patient names, phone numbers or records in a ticket. Describe the problem instead.';

/** The number shown to people: HD-000123. */
export const formatTicketNo = (n: number) => `HD-${String(Math.max(0, Math.floor(n))).padStart(6, '0')}`;

/** What is wrong with a draft ticket or reply, in plain words. Empty text means it can be sent. */
export function validateDraft(subject: string | null, body: string): string {
  if (subject !== null) {
    const s = subject.trim();
    if (s.length < SUBJECT_MIN) return `Write a short title of at least ${SUBJECT_MIN} letters.`;
    if (s.length > SUBJECT_MAX) return `The title can be at most ${SUBJECT_MAX} letters.`;
  }
  const b = body.trim();
  if (!b) return 'Write your message first.';
  if (b.length > BODY_MAX) return `The message can be at most ${BODY_MAX} letters.`;
  return '';
}

/** Turns a database or network error into one sentence a clinic can act on. */
export function helpdeskErrorMessage(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err ?? '');
  if (text.includes('HELPDESK_TOO_MANY_SCREENSHOTS')) return `You can add up to ${SCREENSHOTS_PER_MESSAGE} screenshots per message and ${SCREENSHOTS_PER_TICKET} per ticket.`;
  if (text.includes('HELPDESK_BAD_SCREENSHOT') || text.includes('HELPDESK_NO_RECENT_MESSAGE')) return 'Your message was sent, but a screenshot could not be added. Try adding it again in a reply.';
  if (text.includes('HELPDESK_RATE_LIMIT')) return 'You have sent a lot in the last hour. Please wait a little, or reply on a ticket you already opened.';
  if (text.includes('HELPDESK_CLOSED')) return 'This ticket is closed. Open a new ticket if you still need help.';
  if (text.includes('HELPDESK_NOT_FOUND')) return 'This ticket could not be found. It may belong to someone else in your clinic.';
  if (text.includes('HELPDESK_SUBJECT') || text.includes('HELPDESK_BODY') || text.includes('HELPDESK_CATEGORY') || text.includes('HELPDESK_CONTEXT')) {
    return 'Please check the title and message, then try again.';
  }
  if (/PGRST202|42501|not allowed/i.test(text)) return 'The help desk is not switched on for this clinic yet.';
  return 'Something went wrong. Check your connection and try again.';
}

/** "just now", "5 min ago", "3 h ago", "yesterday", then a date. */
export function formatWhen(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const diff = Math.max(0, now - t);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: days > 300 ? 'numeric' : undefined });
}

export const SCREENSHOTS_PER_MESSAGE = 3;
export const SCREENSHOTS_PER_TICKET = 10;
export const SCREENSHOT_WARNING = 'Screenshots can show patient names, phone numbers or records. Crop them or cover those parts first.';

/** Pictures only, and nothing huge before we shrink it (a 25 MB phone photo is fine; a 200 MB file is not). */
export function screenshotFileProblem(file: { type: string; size: number }): string {
  if (!/^image\/(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(file.type)) return 'Only pictures can be added (PNG, JPG, WebP).';
  if (file.size > 25 * 1024 * 1024) return 'This picture is too large. Take a smaller screenshot.';
  return '';
}
