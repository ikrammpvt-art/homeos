import type { OpdVisit, Patient } from '../types';
import { formatFullName } from './names';
import { findPatients } from './patientSearch';

export type MessageKind = 'new_patient' | 'overdue_followup';
export type ReminderStatus = 'opened' | 'contacted' | 'skipped';
export type NewPatientDatePreset = 'today' | 'yesterday' | 'last7' | 'custom';
export type ReminderStatusFilter = 'all' | 'ready' | 'opened';

export interface MessageTemplate {
  id: string;
  clinicId: string;
  kind: MessageKind;
  name: string;
  body: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageReminderRow {
  id: string;
  clinicId: string;
  patientId: string;
  kind: MessageKind;
  sourceVisitId: string | null;
  anchorDate: string;
  status: ReminderStatus;
  lastOpenedAt: string | null;
  contactedAt: string | null;
  skippedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderTarget {
  kind: MessageKind;
  patientId: string;
  sourceVisitId: string | null;
  anchorDate: string;
}

export interface MessageCandidate extends ReminderTarget {
  patient: Patient;
}

export interface MessageContext {
  patient: Patient;
  clinicName: string;
  followUpDate?: string | null;
}

export const MESSAGE_TEMPLATE_NAME_MAX = 80;
export const MESSAGE_TEMPLATE_BODY_MAX = 1500;

export const MESSAGE_TOKENS = [
  { key: 'patient_name', label: 'Patient name' },
  { key: 'follow_up_date', label: 'Follow-up date' },
  { key: 'clinic_name', label: 'Clinic name' },
] as const;

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_DASH_RE = /^(\d{2})-(\d{2})-(\d{2}|\d{4})$/;
const DMY_SLASH_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const ANY_TOKEN_RE = /\{[^{}]*\}/g;
const PATIENT_TOKEN_RE = /^\{\s*patient\s+name\s*\}$/i;
const FOLLOW_UP_TOKEN_RE = /^\{\s*follow-up\s+date\s*\}$/i;
const CLINIC_TOKEN_RE = /^\{\s*clinic\s+name\s*\}$/i;

function validDateParts(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || year < 1 || year > 9999) return false;
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (!Number.isInteger(day) || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(2000, month - 1, day));
  check.setUTCFullYear(year);
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function isoFromParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function utcTimeForISO(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return date.getTime();
}

const INDIA_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's calendar date in India as YYYY-MM-DD. */
export function clinicTodayISO(now: Date = new Date()): string {
  const parts = INDIA_DATE_FORMATTER.formatToParts(now);
  let year = '';
  let month = '';
  let day = '';
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
  }
  return `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/**
 * Reads the date forms patients carry: ISO YYYY-MM-DD, DD-MM-YY, DD-MM-YYYY and DD/MM/YYYY.
 * Returns YYYY-MM-DD or null. Two-digit years 00-69 become 2000-2069 and 70-99 become 1970-1999.
 */
export function parsePatientDate(value: string | null | undefined): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;

  let year: number;
  let month: number;
  let day: number;

  const iso = ISO_DATE_RE.exec(raw);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else {
    const match = DMY_DASH_RE.exec(raw) || DMY_SLASH_RE.exec(raw);
    if (!match) return null;
    day = Number(match[1]);
    month = Number(match[2]);
    const rawYear = Number(match[3]);
    year = match[3].length === 2 ? (rawYear <= 69 ? 2000 + rawYear : 1900 + rawYear) : rawYear;
  }

  if (!validDateParts(year, month, day)) return null;
  return isoFromParts(year, month, day);
}

export function addDaysISO(iso: string, days: number): string {
  const parsed = parsePatientDate(iso);
  if (!parsed) return '';
  const [year, month, day] = parsed.split('-').map(Number);
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  const step = Number.isFinite(days) ? Math.trunc(days) : 0;
  date.setUTCDate(date.getUTCDate() + step);
  return isoFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Whole calendar days from one date to another: positive when toISO is later. */
export function daysBetweenISO(fromISO: string, toISO: string): number {
  const from = parsePatientDate(fromISO);
  const to = parsePatientDate(toISO);
  if (!from || !to) return Number.NaN;
  return Math.round((utcTimeForISO(to) - utcTimeForISO(from)) / 86_400_000);
}

/** Long date for message copy, for example 21 December 2026. */
export function formatMessageDate(iso: string): string {
  const parsed = parsePatientDate(iso);
  if (!parsed) return '';
  const [year, month, day] = parsed.split('-').map(Number);
  return `${day} ${FULL_MONTHS[month - 1]} ${String(year).padStart(4, '0')}`;
}

export function newPatientDateRange(
  preset: NewPatientDatePreset,
  todayISO: string,
  customFrom?: string | null,
  customTo?: string | null,
): { from: string; to: string } {
  const today = parsePatientDate(todayISO) ?? clinicTodayISO();
  if (preset === 'yesterday') {
    const day = addDaysISO(today, -1);
    return { from: day, to: day };
  }
  if (preset === 'last7') {
    return { from: addDaysISO(today, -6), to: today };
  }
  if (preset === 'custom') {
    const from = parsePatientDate(customFrom) || parsePatientDate(customTo) || today;
    const to = parsePatientDate(customTo) || parsePatientDate(customFrom) || today;
    return from <= to ? { from, to } : { from: to, to: from };
  }
  return { from: today, to: today };
}

export function reminderKey(target: ReminderTarget): string {
  const anchor = String(target.anchorDate ?? '').trim();
  const patientId = String(target.patientId ?? '').trim();
  if (target.kind === 'overdue_followup') {
    const sourceVisitId = String(target.sourceVisitId ?? '').trim();
    if (sourceVisitId) return `overdue_followup|visit:${sourceVisitId}|${anchor}`;
    return `overdue_followup|patient:${patientId}|${anchor}`;
  }
  return `new_patient|patient:${patientId}|${anchor}`;
}

function handledReminderKeys(reminders: MessageReminderRow[], kind: MessageKind): Set<string> {
  const keys = new Set<string>();
  for (const row of reminders || []) {
    if (row.kind !== kind) continue;
    if (row.status === 'contacted' || row.status === 'skipped') keys.add(reminderKey(row));
  }
  return keys;
}

function compareCandidates(a: MessageCandidate, b: MessageCandidate): number {
  const byDate = b.anchorDate.localeCompare(a.anchorDate);
  if (byDate !== 0) return byDate;
  const byName = formatFullName(a.patient).localeCompare(formatFullName(b.patient));
  if (byName !== 0) return byName;
  return a.patientId.localeCompare(b.patientId);
}

export function buildNewPatientCandidates(
  patients: Patient[],
  visits: OpdVisit[],
  reminders: MessageReminderRow[],
  fromISO: string,
  toISO: string,
): MessageCandidate[] {
  const from = parsePatientDate(fromISO);
  const to = parsePatientDate(toISO);
  if (!from || !to || from > to) return [];

  const earliestVisit = new Map<string, string>();
  for (const v of visits || []) {
    const date = parsePatientDate(v.date);
    if (!date) continue;
    const current = earliestVisit.get(v.patientId);
    if (!current || date < current) earliestVisit.set(v.patientId, date);
  }

  const handled = handledReminderKeys(reminders, 'new_patient');
  const candidates: MessageCandidate[] = [];
  for (const patient of patients || []) {
    const anchorDate = parsePatientDate(patient.registeredDate) ?? earliestVisit.get(patient.id) ?? null;
    if (!anchorDate || anchorDate < from || anchorDate > to) continue;
    const target: ReminderTarget = {
      kind: 'new_patient',
      patientId: patient.id,
      sourceVisitId: null,
      anchorDate,
    };
    if (handled.has(reminderKey(target))) continue;
    candidates.push({ ...target, patient });
  }
  return candidates.sort(compareCandidates);
}

function compareVisitRecency(
  a: { date: string; visitNo: number; id: string },
  b: { date: string; visitNo: number; id: string },
): number {
  const byDate = a.date.localeCompare(b.date);
  if (byDate !== 0) return byDate;
  const byVisitNo = a.visitNo - b.visitNo;
  if (byVisitNo !== 0) return byVisitNo;
  return String(a.id).localeCompare(String(b.id));
}

export function buildOverdueCandidates(
  patients: Patient[],
  visits: OpdVisit[],
  reminders: MessageReminderRow[],
  todayISO: string,
): MessageCandidate[] {
  const today = parsePatientDate(todayISO);
  if (!today) return [];

  const latestVisit = new Map<string, { visit: OpdVisit; date: string; visitNo: number; id: string }>();
  for (const v of visits || []) {
    const date = parsePatientDate(v.date);
    if (!date) continue;
    const visitNo = Number.isFinite(v.visitNo) ? v.visitNo : 0;
    const entry = { visit: v, date, visitNo, id: String(v.id ?? '') };
    const current = latestVisit.get(v.patientId);
    if (!current || compareVisitRecency(entry, current) > 0) latestVisit.set(v.patientId, entry);
  }

  const handled = handledReminderKeys(reminders, 'overdue_followup');
  const candidates: MessageCandidate[] = [];
  for (const patient of patients || []) {
    const latest = latestVisit.get(patient.id);
    if (!latest) continue;
    const source = latest.visit;
    if (source.status !== 'Completed') continue;
    const due = parsePatientDate(source.followUpDate);
    if (!due) continue;
    const days = daysBetweenISO(due, today);
    if (!Number.isFinite(days) || days < 2) continue;
    const target: ReminderTarget = {
      kind: 'overdue_followup',
      patientId: patient.id,
      sourceVisitId: source.id,
      anchorDate: due,
    };
    if (handled.has(reminderKey(target))) continue;
    candidates.push({ ...target, patient });
  }
  return candidates.sort(compareCandidates);
}

export function filterCandidatesBySearch(
  candidates: MessageCandidate[],
  patients: Patient[],
  query: string,
): MessageCandidate[] {
  const q = String(query ?? '').trim();
  if (!q) return candidates;
  const hits = findPatients(patients, q, patients.length + 1);
  const ids = new Set(hits.map(hit => hit.patient.id));
  return candidates.filter(candidate => ids.has(candidate.patientId));
}

export function filterCandidatesByStatus(
  candidates: MessageCandidate[],
  reminders: MessageReminderRow[],
  filter: ReminderStatusFilter,
): MessageCandidate[] {
  if (filter === 'all') return candidates;
  const openedKeys = new Set<string>();
  for (const row of reminders || []) {
    if (row.status === 'opened') openedKeys.add(reminderKey(row));
  }
  if (filter === 'opened') return candidates.filter(candidate => openedKeys.has(reminderKey(candidate)));
  return candidates.filter(candidate => !openedKeys.has(reminderKey(candidate)));
}

export function reminderForCandidate(
  candidate: MessageCandidate,
  reminders: MessageReminderRow[],
): MessageReminderRow | undefined {
  const key = reminderKey(candidate);
  return (reminders || []).find(row => reminderKey(row) === key);
}

export function lastActionLabel(
  candidate: MessageCandidate,
  reminders: MessageReminderRow[],
  todayISO: string,
): string {
  const row = reminderForCandidate(candidate, reminders);
  if (!row) return 'Ready';
  if (row.status === 'contacted') return 'Contacted';
  if (row.status === 'skipped') return 'Skipped';
  const today = parsePatientDate(todayISO) ?? String(todayISO ?? '').trim();
  if (row.lastOpenedAt) {
    const opened = new Date(row.lastOpenedAt);
    if (!Number.isNaN(opened.getTime()) && clinicTodayISO(opened) === today) return 'Opened today';
  }
  return 'Opened';
}

export function greetingName(patient: Patient): string {
  const first = String(patient?.firstName ?? '').trim();
  if (first) return first;
  return formatFullName(patient ?? {}, { withTitle: false });
}

export function renderMessageTemplate(body: string, context: MessageContext): string {
  const patientName = context?.patient ? greetingName(context.patient) : '';
  const clinicName = String(context?.clinicName ?? '').trim();
  const followUp = formatMessageDate(context?.followUpDate ?? '');
  return String(body ?? '')
    .replace(/\{\s*patient\s+name\s*\}/gi, () => patientName)
    .replace(/\{\s*follow-up\s+date\s*\}/gi, () => followUp)
    .replace(/\{\s*clinic\s+name\s*\}/gi, () => clinicName);
}

export function templateProblem(kind: MessageKind, name: string, body: string): string | null {
  const cleanName = String(name ?? '').trim();
  const cleanBody = String(body ?? '').trim();
  if (!cleanName) return 'Give the template a name.';
  if (cleanName.length > MESSAGE_TEMPLATE_NAME_MAX) {
    return `Template name must be ${MESSAGE_TEMPLATE_NAME_MAX} characters or fewer.`;
  }
  if (!cleanBody) return 'Write the message body.';
  if (cleanBody.length > MESSAGE_TEMPLATE_BODY_MAX) {
    return `Template body must be ${MESSAGE_TEMPLATE_BODY_MAX} characters or fewer.`;
  }

  const tokens = cleanBody.match(ANY_TOKEN_RE) || [];
  for (const token of tokens) {
    if (PATIENT_TOKEN_RE.test(token) || CLINIC_TOKEN_RE.test(token)) continue;
    if (FOLLOW_UP_TOKEN_RE.test(token)) {
      if (kind === 'new_patient') return '{Follow-up date} can only be used in a follow-up reminder.';
      continue;
    }
    return `Unknown token ${token}. Use {Patient name}, {Clinic name} or {Follow-up date}.`;
  }
  return null;
}

/** Returns 91 plus the 10-digit mobile, or null when the number is not a valid Indian mobile. */
export function whatsAppPhone(raw: string | null | undefined): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  let ten = '';
  if (/^[6-9]\d{9}$/.test(digits)) ten = digits;
  else if (/^0[6-9]\d{9}$/.test(digits)) ten = digits.slice(1);
  else if (/^91[6-9]\d{9}$/.test(digits)) ten = digits.slice(2);
  else return null;
  return `91${ten}`;
}

export function toTenDigitMobile(raw: string | null | undefined): string | null {
  const full = whatsAppPhone(raw);
  return full ? full.slice(-10) : null;
}

export function buildWhatsAppUrl(
  rawPhone: string | null | undefined,
  message: string | null | undefined,
): string | null {
  const phone = whatsAppPhone(rawPhone);
  if (!phone) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(String(message ?? ''))}`;
}
