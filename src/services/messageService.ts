import { supabase } from './supabaseClient';
import { isMissingTableError } from './profileService';
import {
  MESSAGE_TEMPLATE_BODY_MAX,
  MESSAGE_TEMPLATE_NAME_MAX,
} from '../utils/messages';
import type {
  MessageKind,
  MessageReminderRow,
  MessageTemplate,
  ReminderStatus,
  ReminderTarget,
} from '../utils/messages';

/**
 * Saved message templates and reminder actions (migration 20261221120000_messages).
 * The browser talks to Supabase directly; row-level security and column grants decide
 * who may read and write. A database without the migration is reported as "not installed".
 */

export const MESSAGES_UPDATE_MISSING_MESSAGE =
  'The messages database update is not installed yet. Ask the administrator to apply migration 20261221120000_messages.';

const NO_ACCESS_MESSAGE = "You do not have access to this clinic's messages.";
const DUPLICATE_TEMPLATE_MESSAGE = 'A saved template with this name already exists for this kind.';
const TEMPLATE_NOT_FOUND_MESSAGE = 'This saved template was not found or is no longer available.';
const REMINDER_NOT_FOUND_MESSAGE = 'This reminder is no longer available. Please refresh and try again.';

const TEMPLATE_COLUMNS = 'id, clinic_id, kind, name, body, archived_at, created_at, updated_at';
const REMINDER_COLUMNS =
  'id, clinic_id, patient_id, kind, source_visit_id, anchor_date, status, last_opened_at, contacted_at, skipped_at, created_at, updated_at';

interface TemplateRecord {
  id: string;
  clinic_id: string;
  kind: MessageKind;
  name: string;
  body: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ReminderRecord {
  id: string;
  clinic_id: string;
  patient_id: string;
  kind: MessageKind;
  source_visit_id: string | null;
  anchor_date: string;
  status: ReminderStatus;
  last_opened_at: string | null;
  contacted_at: string | null;
  skipped_at: string | null;
  created_at: string;
  updated_at: string;
}

const STARTER_TEMPLATES: ReadonlyArray<{ kind: MessageKind; name: string; body: string }> = [
  {
    kind: 'new_patient',
    name: 'New patient thank-you',
    body: 'Hello {Patient name}, thank you for visiting {Clinic name}. If you have any questions about your treatment or medicines, please reply to this message. We will be glad to help.',
  },
  {
    kind: 'overdue_followup',
    name: 'Gentle follow-up reminder',
    body: 'Hello {Patient name}, this is a gentle reminder from {Clinic name} about your follow-up visit on {Follow-up date}. Please visit the clinic when it is convenient for you, or reply here if you would like to plan another time.',
  },
];

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

function errorCode(error: any): string {
  return String(error?.code || '');
}

function friendlyError(error: any, fallback: string): string {
  if (isMissingTableError(error)) return MESSAGES_UPDATE_MISSING_MESSAGE;
  if (errorCode(error) === '42501') return NO_ACCESS_MESSAGE;
  const message = String(error?.message || '').trim();
  return message || fallback;
}

function templateError(error: any, fallback: string): string {
  const code = errorCode(error);
  if (code === '23505') return DUPLICATE_TEMPLATE_MESSAGE;
  if (code === '23514') return 'The template name or message is not valid.';
  if (code === 'PGRST116') return TEMPLATE_NOT_FOUND_MESSAGE;
  return friendlyError(error, fallback);
}

function reminderError(error: any, fallback: string): string {
  const code = errorCode(error);
  if (code === '23514') return 'That reminder change is not allowed.';
  if (code === '23503') return 'The patient or source visit for this reminder could not be found.';
  if (code === 'PGRST116') return REMINDER_NOT_FOUND_MESSAGE;
  return friendlyError(error, fallback);
}

function mapTemplate(row: TemplateRecord): MessageTemplate {
  return {
    id: row.id,
    clinicId: row.clinic_id,
    kind: row.kind,
    name: row.name,
    body: row.body,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapReminder(row: ReminderRecord): MessageReminderRow {
  return {
    id: row.id,
    clinicId: row.clinic_id,
    patientId: row.patient_id,
    kind: row.kind,
    sourceVisitId: row.source_visit_id,
    anchorDate: row.anchor_date,
    status: row.status,
    lastOpenedAt: row.last_opened_at,
    contactedAt: row.contacted_at,
    skippedAt: row.skipped_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function cleanTemplateText(input: { name: string; body: string }): { name: string; body: string } {
  const name = String(input?.name ?? '').trim();
  const body = String(input?.body ?? '').trim();
  if (!name) throw new Error('Enter a template name.');
  if (name.length > MESSAGE_TEMPLATE_NAME_MAX) {
    throw new Error(`Template name must be ${MESSAGE_TEMPLATE_NAME_MAX} characters or fewer.`);
  }
  if (!body) throw new Error('Enter a message for the template.');
  if (body.length > MESSAGE_TEMPLATE_BODY_MAX) {
    throw new Error(`Message text must be ${MESSAGE_TEMPLATE_BODY_MAX} characters or fewer.`);
  }
  return { name, body };
}

function validKind(kind: MessageKind): boolean {
  return kind === 'new_patient' || kind === 'overdue_followup';
}

function validAction(action: ReminderStatus): boolean {
  return action === 'opened' || action === 'contacted' || action === 'skipped';
}

/**
 * Loads the clinic's active templates. When the clinic has never had any template rows
 * (including archived ones), the two starter templates are created first.
 */
export async function loadMessageTemplates(clinicId: string): Promise<MessageTemplate[]> {
  const client = db();
  if (!clinicId) throw new Error('Choose a clinic to load saved templates.');

  const existing = await client
    .from('message_templates')
    .select('id')
    .eq('clinic_id', clinicId)
    .limit(1);
  if (existing.error) throw new Error(templateError(existing.error, 'Could not load the saved templates.'));

  if (!existing.data || existing.data.length === 0) {
    const seed = await client.from('message_templates').insert(
      STARTER_TEMPLATES.map(template => ({
        clinic_id: clinicId,
        kind: template.kind,
        name: template.name,
        body: template.body,
      })),
    );
    // Another tab may have created the starter templates at the same moment.
    if (seed.error && errorCode(seed.error) !== '23505') {
      throw new Error(templateError(seed.error, 'Could not create the starter templates.'));
    }
  }

  const result = await client
    .from('message_templates')
    .select(TEMPLATE_COLUMNS)
    .eq('clinic_id', clinicId)
    .is('archived_at', null)
    .order('kind', { ascending: true })
    .order('name', { ascending: true });
  if (result.error) throw new Error(templateError(result.error, 'Could not load the saved templates.'));

  return ((result.data || []) as unknown as TemplateRecord[]).map(mapTemplate);
}

export async function createMessageTemplate(
  clinicId: string,
  input: { kind: MessageKind; name: string; body: string },
): Promise<MessageTemplate> {
  const client = db();
  if (!clinicId) throw new Error('Choose a clinic to save this template.');
  if (!validKind(input.kind)) throw new Error('Choose a valid template kind.');
  const { name, body } = cleanTemplateText(input);

  const { data, error } = await client
    .from('message_templates')
    .insert({ clinic_id: clinicId, kind: input.kind, name, body })
    .select(TEMPLATE_COLUMNS)
    .single();
  if (error) throw new Error(templateError(error, 'Could not save the template.'));
  return mapTemplate(data as unknown as TemplateRecord);
}

export async function updateMessageTemplate(
  id: string,
  input: { name: string; body: string },
): Promise<MessageTemplate> {
  const client = db();
  if (!id) throw new Error('Choose a saved template to edit.');
  const { name, body } = cleanTemplateText(input);

  const { data, error } = await client
    .from('message_templates')
    .update({ name, body })
    .eq('id', id)
    .select(TEMPLATE_COLUMNS)
    .single();
  if (error) throw new Error(templateError(error, 'Could not save the template.'));
  return mapTemplate(data as unknown as TemplateRecord);
}

export async function archiveMessageTemplate(id: string): Promise<void> {
  const client = db();
  if (!id) throw new Error('Choose a saved template to archive.');

  const { error } = await client
    .from('message_templates')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .select('id')
    .single();
  if (error) throw new Error(templateError(error, 'Could not archive the template.'));
}

export async function loadMessageReminders(clinicId: string): Promise<MessageReminderRow[]> {
  const client = db();
  if (!clinicId) throw new Error('Choose a clinic to load reminders.');

  const { data, error } = await client
    .from('message_reminders')
    .select(REMINDER_COLUMNS)
    .eq('clinic_id', clinicId);
  if (error) throw new Error(reminderError(error, 'Could not load reminder history.'));

  return ((data || []) as unknown as ReminderRecord[]).map(mapReminder);
}

async function findReminderRow(
  client: NonNullable<typeof supabase>,
  clinicId: string,
  target: ReminderTarget,
): Promise<ReminderRecord | null> {
  let query = client
    .from('message_reminders')
    .select(REMINDER_COLUMNS)
    .eq('clinic_id', clinicId)
    .eq('kind', target.kind)
    .eq('patient_id', target.patientId)
    .eq('anchor_date', target.anchorDate);
  if (target.kind === 'overdue_followup') {
    query = query.eq('source_visit_id', target.sourceVisitId as string);
  }
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(reminderError(error, 'Could not check the reminder.'));
  return (data || null) as unknown as ReminderRecord | null;
}

async function applyReminderAction(
  client: NonNullable<typeof supabase>,
  clinicId: string,
  row: ReminderRecord,
  action: ReminderStatus,
): Promise<MessageReminderRow> {
  if (action === 'opened' && (row.status === 'contacted' || row.status === 'skipped')) {
    return mapReminder(row);
  }

  const now = new Date().toISOString();
  const patch: Record<string, string | null> =
    action === 'opened'
      ? { status: 'opened', last_opened_at: now }
      : action === 'contacted'
        ? { status: 'contacted', contacted_at: now, skipped_at: null }
        : { status: 'skipped', skipped_at: now, contacted_at: null };

  const { data, error } = await client
    .from('message_reminders')
    .update(patch)
    .eq('id', row.id)
    .eq('clinic_id', clinicId)
    .select(REMINDER_COLUMNS)
    .single();
  if (error) throw new Error(reminderError(error, 'Could not save this reminder action.'));
  return mapReminder(data as unknown as ReminderRecord);
}

/**
 * Records opened, contacted or skipped for the reminder identified by the target's unique key.
 * Opening never downgrades a contacted or skipped row. Concurrent inserts retry through update.
 */
export async function recordReminderAction(
  clinicId: string,
  target: ReminderTarget,
  action: ReminderStatus,
): Promise<MessageReminderRow> {
  const client = db();
  if (!clinicId || !target?.patientId || !target?.anchorDate) {
    throw new Error('A reminder needs a clinic, patient and date.');
  }
  if (!validKind(target.kind)) throw new Error('Choose a valid reminder kind.');
  if (target.kind === 'overdue_followup' && !target.sourceVisitId) {
    throw new Error('A follow-up reminder needs its source visit.');
  }
  if (!validAction(action)) throw new Error('Choose a valid reminder action.');

  const existing = await findReminderRow(client, clinicId, target);
  if (existing) return applyReminderAction(client, clinicId, existing, action);

  const now = new Date().toISOString();
  const insert = await client
    .from('message_reminders')
    .insert({
      clinic_id: clinicId,
      patient_id: target.patientId,
      kind: target.kind,
      source_visit_id: target.kind === 'overdue_followup' ? target.sourceVisitId : null,
      anchor_date: target.anchorDate,
      status: action,
      last_opened_at: action === 'opened' ? now : null,
      contacted_at: action === 'contacted' ? now : null,
      skipped_at: action === 'skipped' ? now : null,
    })
    .select(REMINDER_COLUMNS)
    .single();

  if (!insert.error) return mapReminder(insert.data as unknown as ReminderRecord);

  // Another tab inserted the same unique key between our read and insert.
  if (errorCode(insert.error) === '23505') {
    const raced = await findReminderRow(client, clinicId, target);
    if (raced) return applyReminderAction(client, clinicId, raced, action);
  }
  throw new Error(reminderError(insert.error, 'Could not save this reminder action.'));
}
