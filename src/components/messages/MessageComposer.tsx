import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Phone,
  RotateCcw,
  SkipForward,
} from 'lucide-react';
import type { MessageCandidate, MessageContext, MessageTemplate } from '../../utils/messages';
import {
  MESSAGE_TOKENS,
  buildWhatsAppUrl,
  daysBetweenISO,
  formatMessageDate,
  reminderKey,
  renderMessageTemplate,
  whatsAppPhone,
} from '../../utils/messages';
import { formatFullName } from '../../utils/names';
import { PatientAvatar } from '../PatientAvatar';

interface MessageComposerProps {
  candidate: MessageCandidate;
  templates: MessageTemplate[];
  selectedTemplateId: string | null;
  onSelectTemplate: (templateId: string) => void;
  clinicName: string;
  todayISO: string;
  onBack: () => void;
  onEditTemplates: () => void;
  onAddMobile: () => void;
  onRecordOpened: (candidate: MessageCandidate) => Promise<void>;
  onAction: (candidate: MessageCandidate, action: 'contacted' | 'skipped') => Promise<void>;
}

const fieldClass =
  'w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700';

const primaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 px-5 rounded-lg bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white text-sm font-semibold whitespace-normal text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';

const quietButton =
  'inline-flex min-h-11 items-center justify-center gap-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';

/** Recipient summary, editable message built from a saved template, preview and reminder actions. */
export const MessageComposer: React.FC<MessageComposerProps> = ({
  candidate,
  templates,
  selectedTemplateId,
  onSelectTemplate,
  clinicName,
  todayISO,
  onBack,
  onEditTemplates,
  onAddMobile,
  onRecordOpened,
  onAction,
}) => {
  const kind = candidate.kind;
  const kindTemplates = useMemo(
    () => templates.filter(template => template.kind === kind),
    [templates, kind],
  );
  const template = kindTemplates.find(row => row.id === selectedTemplateId) ?? kindTemplates[0] ?? null;
  const context = useMemo<MessageContext>(
    () => ({
      patient: candidate.patient,
      clinicName,
      followUpDate: kind === 'overdue_followup' ? candidate.anchorDate : null,
    }),
    [candidate.patient, clinicName, kind, candidate.anchorDate],
  );

  const candidateKey = reminderKey(candidate);
  const [draft, setDraft] = useState(() => (template ? renderMessageTemplate(template.body, context) : ''));
  const [pendingAction, setPendingAction] = useState<'contacted' | 'skipped' | null>(null);
  const [actionError, setActionError] = useState('');
  const [openedNotice, setOpenedNotice] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // A new patient or a changed template starts the draft from the rendered template again.
  useEffect(() => {
    setDraft(template ? renderMessageTemplate(template.body, context) : '');
    // The context object changes when the patient's phone is corrected; that must not wipe an edited draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidateKey, template?.id, template?.body, clinicName, candidate.anchorDate]);

  const patientName = formatFullName(candidate.patient, { withTitle: false }) || 'Unnamed patient';
  const haveTemplate = Boolean(template);
  const fullPhone = whatsAppPhone(candidate.patient.phone);
  const hasPhone = Boolean(fullPhone);
  const phoneDisplay = fullPhone ? `+${fullPhone.slice(0, 2)} ${fullPhone.slice(2, 7)} ${fullPhone.slice(7)}` : '';
  const renderedDraft = renderMessageTemplate(draft, context);
  const waUrl = haveTemplate && hasPhone ? buildWhatsAppUrl(candidate.patient.phone, renderedDraft) : null;
  const tokenOptions = MESSAGE_TOKENS.filter(token => kind === 'overdue_followup' || token.key !== 'follow_up_date');
  const daysOverdue = kind === 'overdue_followup' ? daysBetweenISO(candidate.anchorDate, todayISO) : 0;

  const insertToken = (label: string) => {
    if (!haveTemplate) return;
    const token = `{${label}}`;
    const textarea = textareaRef.current;
    if (!textarea) {
      setDraft(previous => previous + token);
      return;
    }
    const start = textarea.selectionStart ?? draft.length;
    const end = textarea.selectionEnd ?? draft.length;
    const nextDraft = draft.slice(0, start) + token + draft.slice(end);
    setDraft(nextDraft);
    window.requestAnimationFrame(() => {
      textarea.focus();
      const caret = start + token.length;
      textarea.setSelectionRange(caret, caret);
    });
  };

  const resetDraft = () => {
    setDraft(template ? renderMessageTemplate(template.body, context) : '');
    setActionError('');
    setOpenedNotice('');
  };

  const openWhatsApp = () => {
    setOpenedNotice('');
    void onRecordOpened(candidate).catch(error => {
      if (!aliveRef.current) return;
      const detail = error instanceof Error ? error.message.trim() : '';
      setOpenedNotice(
        detail
          ? `WhatsApp opened, but the action was not saved. ${detail}`
          : 'WhatsApp opened, but the action was not saved.',
      );
    });
  };

  const runAction = async (action: 'contacted' | 'skipped') => {
    if (pendingAction || !haveTemplate) return;
    setActionError('');
    setPendingAction(action);
    try {
      await onAction(candidate, action);
    } catch (error) {
      if (aliveRef.current) {
        setActionError(
          error instanceof Error && error.message.trim()
            ? error.message
            : 'Could not save this reminder action. Check your connection and try again.',
        );
      }
    } finally {
      if (aliveRef.current) setPendingAction(null);
    }
  };

  return (
    <article className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:text-slate-200 dark:hover:bg-slate-800 lg:hidden cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back
        </button>
        <h2 className="ml-auto text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Message
        </h2>
      </div>

      <div className="flex min-w-0 items-start gap-3">
        <PatientAvatar photoUrl={candidate.patient.photoUrl} name={patientName} size="lg" />
        <div className="min-w-0">
          <p className="break-words text-base font-semibold text-slate-900 dark:text-slate-50">{patientName}</p>
          <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
            PRN {candidate.patient.prn || 'Not set'}
          </p>
          <p className={`mt-1 break-all text-sm ${hasPhone ? 'text-slate-700 dark:text-slate-200' : 'text-amber-800 dark:text-amber-200'}`}>
            {hasPhone ? phoneDisplay : 'No mobile number'}
          </p>
        </div>
      </div>

      {kind === 'overdue_followup' ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-100">
          <span className="font-medium">Follow-up due {formatMessageDate(candidate.anchorDate)}</span>
          <span className="text-amber-800/70 dark:text-amber-200/70" aria-hidden="true">·</span>
          <span>{daysOverdue} {daysOverdue === 1 ? 'day' : 'days'} overdue</span>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-200">
          Registered {formatMessageDate(candidate.anchorDate)}
        </div>
      )}

      {haveTemplate ? (
        <>
          <div>
            <label htmlFor="message-template" className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-200">
              Saved template
            </label>
            <select
              id="message-template"
              value={template?.id ?? ''}
              onChange={event => onSelectTemplate(event.target.value)}
              disabled={pendingAction !== null}
              className={fieldClass}
            >
              {kindTemplates.map(row => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="message-draft" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                Message
              </label>
              <button
                type="button"
                onClick={resetDraft}
                disabled={pendingAction !== null}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50 disabled:cursor-not-allowed dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset to template
              </button>
            </div>
            <textarea
              ref={textareaRef}
              id="message-draft"
              rows={6}
              value={draft}
              onChange={event => setDraft(event.target.value)}
              disabled={pendingAction !== null}
              className={`${fieldClass} py-2 resize-y`}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">Insert token:</span>
              {tokenOptions.map(token => (
                <button
                  key={token.key}
                  type="button"
                  onClick={() => insertToken(token.label)}
                  disabled={pendingAction !== null}
                  className="min-h-11 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50 disabled:cursor-not-allowed dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {token.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-slate-800 dark:text-slate-200">Preview</h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Tokens are filled in</span>
            </div>
            <div className="max-h-72 min-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-100">
              {renderedDraft.trim() ? renderedDraft : 'The message preview appears here.'}
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800/60 dark:bg-amber-950/30">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-amber-50">
              No saved template for {kind === 'new_patient' ? 'new patients' : 'overdue follow-ups'} yet.
            </p>
            <p className="mt-1 text-sm text-slate-700 dark:text-amber-100/80">
              Messages start from a saved template. Add or restore one to write and send a message.
            </p>
          </div>
          <button type="button" onClick={onEditTemplates} className={quietButton}>
            Edit saved templates
          </button>
        </div>
      )}

      {actionError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
          {actionError}
        </p>
      )}
      {openedNotice && (
        <p role="status" aria-live="polite" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-100">
          {openedNotice}
        </p>
      )}

      <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          {waUrl ? (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={openWhatsApp}
              className={primaryButton}
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              Open in WhatsApp
            </a>
          ) : !hasPhone ? (
            <button type="button" onClick={onAddMobile} className={primaryButton}>
              <Phone className="w-4 h-4" aria-hidden="true" />
              Add number
            </button>
          ) : (
            <button type="button" disabled className={primaryButton}>
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              Open in WhatsApp
            </button>
          )}

          <button
            type="button"
            onClick={() => void runAction('contacted')}
            disabled={!haveTemplate || pendingAction !== null}
            className={quietButton}
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            {pendingAction === 'contacted' ? 'Marking' : 'Mark as contacted'}
          </button>
          <button
            type="button"
            onClick={() => void runAction('skipped')}
            disabled={!haveTemplate || pendingAction !== null}
            title="Skip only this reminder for this due date."
            className={quietButton}
          >
            <SkipForward className="w-4 h-4" aria-hidden="true" />
            {pendingAction === 'skipped' ? 'Skipping' : 'Skip reminder'}
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Review and tap Send in the clinic's WhatsApp account. Opening WhatsApp does not confirm sending.
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Skip reminder hides this due date only. It does not remove the patient from future reminders.
        </p>
      </div>
    </article>
  );
};
