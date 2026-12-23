import type { OpdVisit, Vitals } from '../types';
import { NOT_RECORDED, recordedText } from './visitHistory';

export type HistorySort = 'newest' | 'oldest';

export interface HistoryFilters {
  year: number;
  month: number | 'all';
  query: string;
  sort: HistorySort;
}

export interface FollowUpMetric {
  key: 'weight' | 'height' | 'bmi' | 'pulse' | 'bp' | 'respiratoryRate' | 'spo2' | 'rbs';
  label: string;
  value: string;
  unit: string;
  recorded: boolean;
}

export interface FollowUpNotes {
  chief: string;
  associated: string;
  synthesis: string;
}

export interface FollowUpFee {
  value: string;
  recorded: boolean;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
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
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

interface ParsedDate {
  year: number;
  month: number;
  day: number;
}

function parseIsoDate(date: string): ParsedDate | null {
  const raw = String(date ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const maxDay = month === 2 && leap ? 29 : DAYS_IN_MONTH[month - 1];
  if (day > maxDay) return null;
  return { year, month, day };
}

function rawDateText(date: string): string {
  return String(date ?? '').trim();
}

export function shortVisitDate(date: string): string {
  const parsed = parseIsoDate(date);
  if (!parsed) return rawDateText(date);
  return `${String(parsed.day).padStart(2, '0')} ${SHORT_MONTHS[parsed.month - 1]}`;
}

export function fullVisitDate(date: string): string {
  const parsed = parseIsoDate(date);
  if (!parsed) return rawDateText(date);
  return `${parsed.day} ${FULL_MONTHS[parsed.month - 1]} ${parsed.year}`;
}

export function visitYear(date: string): number | null {
  return parseIsoDate(date)?.year ?? null;
}

export function visitMonth(date: string): number | null {
  return parseIsoDate(date)?.month ?? null;
}

function validVisitNo(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

export function visitLabel(visit: Pick<OpdVisit, 'visitNo'>): string {
  const number = validVisitNo(visit?.visitNo);
  if (number === null) return 'Follow-up';
  return `Follow-up ${String(number).padStart(2, '0')}`;
}

type ChronoVisit = Pick<OpdVisit, 'id' | 'visitNo' | 'date'>;

/** Negative when a is older than b; visit number first, then date, then id. */
function compareChronology(a: ChronoVisit, b: ChronoVisit): number {
  const aNo = validVisitNo(a.visitNo);
  const bNo = validVisitNo(b.visitNo);
  if (aNo !== null && bNo !== null && aNo !== bNo) return aNo - bNo;
  const byDate = String(a.date ?? '').localeCompare(String(b.date ?? ''));
  if (byDate !== 0) return byDate;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

export function historyYears(history: OpdVisit[]): number[] {
  const years = new Set<number>();
  for (const visit of history) {
    const year = visitYear(visit.date);
    if (year !== null) years.add(year);
  }
  return [...years].sort((a, b) => b - a);
}

export function defaultHistoryYear(history: OpdVisit[]): number {
  let newest: OpdVisit | null = null;
  for (const visit of history) {
    if (visitYear(visit.date) === null) continue;
    if (!newest || compareChronology(visit, newest) > 0) newest = visit;
  }
  if (!newest) return new Date().getFullYear();
  return visitYear(newest.date) ?? new Date().getFullYear();
}

function queryHaystack(visit: OpdVisit): string {
  return [
    visitLabel(visit),
    shortVisitDate(visit.date),
    fullVisitDate(visit.date),
    recordedText(visit.caseHistory?.chiefComplaints),
    recordedText(visit.caseHistory?.associatedComplaints),
    recordedText(visit.caseHistory?.summaryOfTheCase),
  ]
    .join(' ')
    .toLowerCase();
}

export function filterHistoryVisits(history: OpdVisit[], filters: HistoryFilters): OpdVisit[] {
  const query = String(filters.query ?? '').trim().toLowerCase();
  const terms = query ? query.split(/\s+/) : [];
  const direction = filters.sort === 'oldest' ? 1 : -1;

  return history
    .filter(visit => {
      if (visitYear(visit.date) !== filters.year) return false;
      if (filters.month !== 'all' && visitMonth(visit.date) !== filters.month) return false;
      if (terms.length === 0) return true;
      const haystack = queryHaystack(visit);
      return terms.every(term => haystack.includes(term));
    })
    .sort((a, b) => direction * compareChronology(a, b));
}

function metricNumber(value: unknown): string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text || text === '-') return null;
    const number = Number(text);
    return Number.isFinite(number) ? String(number) : null;
  }
  return null;
}

export function followUpMetrics(vitals?: Partial<Vitals> | null): FollowUpMetric[] {
  const v = vitals || {};

  const scalar = (
    key: FollowUpMetric['key'],
    label: string,
    unit: string,
    raw: unknown,
  ): FollowUpMetric => {
    const value = metricNumber(raw);
    return { key, label, value: value ?? NOT_RECORDED, unit, recorded: value !== null };
  };

  const sys = metricNumber(v.bpSys);
  const dia = metricNumber(v.bpDia);
  const bpValue = sys === null && dia === null ? NOT_RECORDED : `${sys ?? '?'}/${dia ?? '?'}`;

  return [
    scalar('weight', 'Weight', 'kg', v.weightKg),
    scalar('height', 'Height', 'cm', v.heightCm),
    scalar('bmi', 'BMI', '', v.bmi),
    scalar('pulse', 'Pulse', 'bpm', v.pulseBpm),
    { key: 'bp', label: 'BP', value: bpValue, unit: 'mmHg', recorded: sys !== null || dia !== null },
    scalar('respiratoryRate', 'Respiratory rate', '/min', v.rrBpm),
    scalar('spo2', 'SpO₂', '%', v.spo2Pct),
    scalar('rbs', 'Random blood sugar', 'mg/dL', v.bslR),
  ];
}

export function followUpFee(feesCharged: unknown): FollowUpFee {
  if (feesCharged === null || feesCharged === undefined) return { value: NOT_RECORDED, recorded: false };
  if (typeof feesCharged === 'string' && feesCharged.trim() === '') return { value: NOT_RECORDED, recorded: false };
  if (typeof feesCharged !== 'number' && typeof feesCharged !== 'string') return { value: NOT_RECORDED, recorded: false };
  const amount = Number(feesCharged);
  if (!Number.isFinite(amount) || amount < 0) return { value: NOT_RECORDED, recorded: false };
  return { value: `₹${amount.toLocaleString('en-IN')}`, recorded: true };
}

export function followUpNotes(visit: Pick<OpdVisit, 'caseHistory'>): FollowUpNotes {
  const history = visit?.caseHistory;
  return {
    chief: recordedText(history?.chiefComplaints) || NOT_RECORDED,
    associated: recordedText(history?.associatedComplaints) || NOT_RECORDED,
    synthesis: recordedText(history?.summaryOfTheCase) || NOT_RECORDED,
  };
}

export function latestHistoryVisitId(history: OpdVisit[]): string | null {
  if (history.length === 0) return null;
  let latest = history[0];
  for (let i = 1; i < history.length; i += 1) {
    if (compareChronology(history[i], latest) > 0) latest = history[i];
  }
  return latest.id;
}

export function historyPosition(
  history: OpdVisit[],
  selectedVisitId: string | null,
): { position: number; total: number } {
  const total = history.length;
  if (!selectedVisitId) return { position: 0, total };
  const sorted = [...history].sort(compareChronology);
  const index = sorted.findIndex(visit => visit.id === selectedVisitId);
  return { position: index === -1 ? 0 : index + 1, total };
}

export function adjacentHistoryVisits(
  visible: OpdVisit[],
  selectedVisitId: string | null,
): { olderId: string | null; newerId: string | null } {
  if (!selectedVisitId) return { olderId: null, newerId: null };
  const sorted = [...visible].sort(compareChronology);
  const index = sorted.findIndex(visit => visit.id === selectedVisitId);
  if (index === -1) return { olderId: null, newerId: null };
  return {
    olderId: sorted[index - 1]?.id ?? null,
    newerId: sorted[index + 1]?.id ?? null,
  };
}

export function historyFooterText(
  visibleCount: number,
  yearTotal: number,
  filtered: boolean,
  overflowing: boolean,
): string {
  const plural = (count: number) => (count === 1 ? 'visit' : 'visits');
  const hint = overflowing ? ' · Scroll to view earlier visits' : '';
  if (!filtered) return `${visibleCount} ${plural(visibleCount)}${hint}`;
  if (visibleCount === 0) return 'No matching visits';
  return `${visibleCount} of ${yearTotal} ${plural(yearTotal)} shown${hint}`;
}
