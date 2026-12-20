import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Plus, X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { formatFullName } from '../../utils/names';
import {
  MESSAGE_TEMPLATE_BODY_MAX,
  MESSAGE_TEMPLATE_NAME_MAX,
  MESSAGE_TOKENS,
  renderMessageTemplate,
  templateProblem,
  type MessageCandidate,
  type MessageKind,
  type MessageTemplate,
} from '../../utils/messages';
import {
  archiveMessageTemplate,
  createMessageTemplate,
  updateMessageTemplate,
} from '../../services/messageService';

interface SavedTemplatesModalProps {
  clinicId: string;
  templates: MessageTemplate[];
  initialKind: MessageKind;
  candidate: MessageCandidate | null;
  clinicName: string;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

const KIND_LABEL: Record<MessageKind, string> = {
  new_patient: 'New patients',
  overdue_followup: 'Overdue follow-ups',
};

const KIND_LOWER: Record<MessageKind, string> = {
  new_patient: 'new patients',
  overdue_followup: 'overdue follow-ups',
};

const fieldClass =
  'w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700';

const primaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 px-5 rounded-lg bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer';

const quietButton =
  'inline-flex min-h-11 items-center justify-center gap-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer';

function sortTemplates(list: MessageTemplate[]): MessageTemplate[] {
  return [...list].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

function messageFrom(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return fallback;
}

/** Clinic-shared message templates for new patients and overdue follow-ups. */
export const SavedTemplatesModal: React.FC<SavedTemplatesModalProps> = ({
  clinicId,
  templates,
  initialKind,
  candidate,
  clinicName,
  onClose,
  onChanged,
}) => {
  const [localTemplates, setLocalTemplates] = useState<MessageTemplate[]>(() => sortTemplates(templates));
  const [kind, setKind] = useState<MessageKind>(initialKind);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState<'save' | 'archive' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [archiveConfirmId, setArchiveConfirmId] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const newKindRef = useRef<HTMLButtonElement>(null);
  const overdueKindRef = useRef<HTMLButtonElement>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    setLocalTemplates(sortTemplates(templates));
  }, [templates]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const requestClose = () => {
    if (!busy) onClose();
  };
  const dialogRef = useDialogFocus<HTMLDivElement>(true, requestClose);

  const kindTemplates = useMemo(() => localTemplates.filter(template => template.kind === kind), [localTemplates, kind]);
  const tokenOptions = useMemo(
    () => MESSAGE_TOKENS.filter(token => kind === 'overdue_followup' || token.key !== 'follow_up_date'),
    [kind],
  );

  const previewContext = candidate && candidate.kind === kind
    ? {
        patient: candidate.patient,
        clinicName,
        followUpDate: candidate.kind === 'overdue_followup' ? candidate.anchorDate : null,
      }
    : null;
  const previewText = previewContext ? renderMessageTemplate(body, previewContext) : body;

  const clearMessages = () => {
    setError('');
    setNotice('');
  };

  const switchKind = (next: MessageKind) => {
    if (next === kind) return;
    setKind(next);
    setEditingId(null);
    setName('');
    setBody('');
    setArchiveConfirmId(null);
    clearMessages();
  };

  const onKindKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next: MessageKind = kind === 'new_patient' ? 'overdue_followup' : 'new_patient';
    switchKind(next);
    (next === 'new_patient' ? newKindRef : overdueKindRef).current?.focus();
  };

  const startNew = () => {
    setEditingId(null);
    setName('');
    setBody('');
    setArchiveConfirmId(null);
    clearMessages();
  };

  const editTemplate = (template: MessageTemplate) => {
    setEditingId(template.id);
    setName(template.name);
    setBody(template.body);
    setArchiveConfirmId(null);
    clearMessages();
  };

  const insertToken = (label: string) => {
    const token = `{${label}}`;
    const textarea = bodyRef.current;
    if (!textarea) {
      setBody(previous => previous + token);
      return;
    }
    const start = textarea.selectionStart ?? body.length;
    const end = textarea.selectionEnd ?? body.length;
    const nextBody = body.slice(0, start) + token + body.slice(end);
    setBody(nextBody);
    setError('');
    window.requestAnimationFrame(() => {
      textarea.focus();
      const caret = start + token.length;
      textarea.setSelectionRange(caret, caret);
    });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    clearMessages();
    const problem = templateProblem(kind, name, body);
    if (problem) {
      setError(problem);
      return;
    }
    if (!clinicId) {
      setError('Choose a clinic before saving a template.');
      return;
    }
    setBusy('save');
    try {
      const saved = editingId
        ? await updateMessageTemplate(editingId, { name, body })
        : await createMessageTemplate(clinicId, { kind, name, body });
      if (aliveRef.current) {
        setLocalTemplates(previous => {
          const existing = previous.findIndex(template => template.id === saved.id);
          if (existing === -1) return sortTemplates([...previous, saved]);
          const copy = [...previous];
          copy[existing] = saved;
          return sortTemplates(copy);
        });
        setEditingId(saved.id);
        setName(saved.name);
        setBody(saved.body);
        setNotice('Template saved.');
      }
      try {
        await onChanged();
      } catch {
        // The Messages screen shows its own refresh error if reloading fails.
      }
    } catch (err) {
      if (aliveRef.current) setError(messageFrom(err, 'Could not save this template.'));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const askArchive = (template: MessageTemplate) => {
    clearMessages();
    const activeForKind = localTemplates.filter(row => row.kind === template.kind).length;
    if (activeForKind <= 1) {
      setArchiveConfirmId(null);
      setError(`Keep at least one active template for ${KIND_LOWER[template.kind]}. Add another template first.`);
      return;
    }
    setArchiveConfirmId(template.id);
  };

  const archive = async (template: MessageTemplate) => {
    if (busy) return;
    clearMessages();
    const remaining = localTemplates.filter(row => row.kind === template.kind && row.id !== template.id).length;
    if (remaining === 0) {
      setArchiveConfirmId(null);
      setError(`Keep at least one active template for ${KIND_LOWER[template.kind]}. Add another template first.`);
      return;
    }
    setBusy('archive');
    try {
      await archiveMessageTemplate(template.id);
      if (aliveRef.current) {
        setLocalTemplates(previous => previous.filter(row => row.id !== template.id));
        setArchiveConfirmId(null);
        if (editingId === template.id) {
          setEditingId(null);
          setName('');
          setBody('');
        }
        setNotice('Template archived.');
      }
      try {
        await onChanged();
      } catch {
        // The Messages screen shows its own refresh error if reloading fails.
      }
    } catch (err) {
      if (aliveRef.current) setError(messageFrom(err, 'Could not archive this template.'));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-slate-900/50 backdrop-blur-xs p-3 sm:p-4 animate-modal-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-templates-title"
        tabIndex={-1}
        className="my-4 w-full max-w-4xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-modal-dialog"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 id="saved-templates-title" className="text-base font-semibold text-slate-900 dark:text-white">
              Saved templates
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Shared by everyone in the clinic. Tokens fill in when you pick a patient.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy !== null}
            aria-label="Close saved templates"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-4 py-4 sm:px-5 sm:py-5">
          <div
            role="tablist"
            aria-label="Template kind"
            onKeyDown={onKindKeyDown}
            className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-slate-900/5 p-1 dark:bg-white/5"
          >
            {(['new_patient', 'overdue_followup'] as MessageKind[]).map(option => {
              const active = kind === option;
              return (
                <button
                  key={option}
                  ref={option === 'new_patient' ? newKindRef : overdueKindRef}
                  type="button"
                  role="tab"
                  id={`saved-templates-tab-${option}`}
                  data-tile
                  aria-selected={active}
                  aria-controls="saved-templates-panel"
                  tabIndex={active ? 0 : -1}
                  onClick={() => switchKind(option)}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-white font-medium text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {KIND_LABEL[option]}
                  <span className="rounded-full bg-slate-900/5 px-1.5 py-0.5 text-[11px] font-semibold dark:bg-white/10">
                    {localTemplates.filter(template => template.kind === option).length}
                  </span>
                </button>
              );
            })}
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
              {notice}
            </p>
          )}

          <div
            id="saved-templates-panel"
            role="tabpanel"
            aria-labelledby={`saved-templates-tab-${kind}`}
            className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.25fr)]"
          >
            <section aria-labelledby="template-list-heading" className="min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 id="template-list-heading" className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Active templates
                </h3>
                <button type="button" onClick={startNew} disabled={busy !== null} className={quietButton}>
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  New template
                </button>
              </div>

              {kindTemplates.length === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
                  No active templates for this kind yet. Use New template to add one.
                </p>
              ) : (
                <ul className="space-y-2">
                  {kindTemplates.map(template => {
                    const selectedForEdit = editingId === template.id;
                    const confirmingArchive = archiveConfirmId === template.id;
                    return (
                      <li
                        key={template.id}
                        className={`rounded-xl border px-2 py-2 ${
                          selectedForEdit
                            ? 'border-slate-400 bg-slate-50 dark:border-slate-500 dark:bg-white/5'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-start gap-1">
                          <button
                            type="button"
                            data-tile
                            aria-current={selectedForEdit ? 'true' : undefined}
                            onClick={() => editTemplate(template)}
                            disabled={busy !== null}
                            className="min-h-11 min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                          >
                            <span className="block break-words text-sm font-medium text-slate-900 dark:text-slate-100">
                              {template.name}
                            </span>
                            <span className="mt-0.5 line-clamp-2 block break-words text-xs text-slate-500 dark:text-slate-400">
                              {template.body}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => askArchive(template)}
                            disabled={busy !== null}
                            aria-label={`Archive ${template.name}`}
                            title={`Archive ${template.name}`}
                            className="min-h-11 min-w-11 shrink-0 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50 cursor-pointer"
                          >
                            <Archive className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>

                        {confirmingArchive && (
                          <div className="mt-2 space-y-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 dark:border-rose-900 dark:bg-rose-950/30">
                            <p className="text-xs text-rose-900 dark:text-rose-200">
                              Archive "{template.name}"? It will stop appearing in the template list.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => void archive(template)}
                                disabled={busy !== null}
                                className="min-h-11 px-3 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-rose-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                              >
                                {busy === 'archive' ? 'Archiving' : 'Archive'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setArchiveConfirmId(null)}
                                disabled={busy !== null}
                                className="min-h-11 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <form onSubmit={save} noValidate className="min-w-0 space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {editingId ? 'Edit template' : 'New template'}
              </h3>

              <div>
                <label htmlFor="template-name" className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-200">
                  Template name
                </label>
                <input
                  id="template-name"
                  value={name}
                  onChange={event => {
                    setName(event.target.value);
                    setError('');
                    setNotice('');
                  }}
                  disabled={busy !== null}
                  autoComplete="off"
                  className={fieldClass}
                  placeholder="For example: New patient thank-you"
                />
                <p className={`mt-1 text-right text-[11px] ${name.length > MESSAGE_TEMPLATE_NAME_MAX ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`}>
                  {name.length} / {MESSAGE_TEMPLATE_NAME_MAX}
                </p>
              </div>

              <div>
                <label htmlFor="template-body" className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-200">
                  Message
                </label>
                <textarea
                  ref={bodyRef}
                  id="template-body"
                  rows={6}
                  value={body}
                  onChange={event => {
                    setBody(event.target.value);
                    setError('');
                    setNotice('');
                  }}
                  disabled={busy !== null}
                  aria-describedby="template-body-count"
                  className={`${fieldClass} py-2 resize-y`}
                  placeholder="Write the message. Use the token buttons to insert patient, clinic or follow-up details."
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2" aria-label="Insert token">
                    {tokenOptions.map(token => (
                      <button
                        key={token.key}
                        type="button"
                        onClick={() => insertToken(token.label)}
                        disabled={busy !== null}
                        className="min-h-11 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50 disabled:cursor-not-allowed dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {token.label}
                      </button>
                    ))}
                  </div>
                  <span
                    id="template-body-count"
                    className={`text-right text-[11px] ${body.length > MESSAGE_TEMPLATE_BODY_MAX ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`}
                  >
                    {body.length} / {MESSAGE_TEMPLATE_BODY_MAX}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="mb-1 text-sm font-medium text-slate-800 dark:text-slate-200">Preview</h4>
                <div className="max-h-56 min-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-100">
                  {previewText.trim() ? previewText : 'Message preview appears here.'}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {previewContext
                    ? `Uses ${formatFullName(candidate!.patient, { withTitle: false }) || 'the selected patient'} for this preview.`
                    : 'Tokens stay as written until a patient of this kind is selected.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                <button type="button" onClick={requestClose} disabled={busy !== null} className={quietButton}>
                  Close
                </button>
                <button type="submit" disabled={busy !== null} className={primaryButton}>
                  {busy === 'save' ? 'Saving' : editingId ? 'Save changes' : 'Save template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
