import React from 'react';
import type { MessageCandidate, MessageKind, MessageReminderRow } from '../../utils/messages';
import {
  daysBetweenISO,
  formatMessageDate,
  lastActionLabel,
  reminderKey,
  whatsAppPhone,
} from '../../utils/messages';
import { formatFullName } from '../../utils/names';
import { PatientAvatar } from '../PatientAvatar';

interface MessageListProps {
  candidates: MessageCandidate[];
  selectedKey: string | null;
  reminderByKey: Map<string, MessageReminderRow>;
  todayISO: string;
  tab: MessageKind;
  emptyTitle: string;
  emptyDescription: string;
  onSelect: (candidate: MessageCandidate) => void;
}

function actionTone(label: string): string {
  if (label === 'Ready' || label === 'Add number') {
    return 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200';
  }
  if (label === 'Opened today') {
    return 'border-teal-200 bg-teal-50 text-teal-900 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200';
  }
  return 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';
}

/** The left pane on desktop and the only pane on phones until a patient is chosen. */
export const MessageList: React.FC<MessageListProps> = ({
  candidates,
  selectedKey,
  reminderByKey,
  todayISO,
  tab,
  emptyTitle,
  emptyDescription,
  onSelect,
}) => {
  if (candidates.length === 0) {
    return (
      <div className="px-4 py-10 text-center space-y-1">
        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{emptyTitle}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">{emptyDescription}</p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-200 dark:divide-slate-800">
      {candidates.map(candidate => {
        const key = reminderKey(candidate);
        const selected = selectedKey === key;
        const isOverdue = candidate.kind === 'overdue_followup';
        const patientName = formatFullName(candidate.patient, { withTitle: false }) || 'Unnamed patient';
        const phoneText = String(candidate.patient.phone || '').trim();
        const fullPhone = whatsAppPhone(candidate.patient.phone);
        const reminderRow = reminderByKey.get(key);
        const actionLabel = fullPhone
          ? lastActionLabel(candidate, reminderRow ? [reminderRow] : [], todayISO)
          : 'Add number';
        const daysOverdue = isOverdue ? daysBetweenISO(candidate.anchorDate, todayISO) : 0;

        return (
          <li key={key}>
            <button
              type="button"
              data-tile
              aria-current={selected ? 'true' : undefined}
              onClick={() => onSelect(candidate)}
              className={`w-full min-h-11 px-4 py-3 text-left cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-700 ${
                selected ? 'bg-slate-100 dark:bg-white/10' : 'hover:bg-slate-50 dark:hover:bg-white/5'
              }`}
            >
              <div className="flex min-w-0 items-start gap-3">
                <PatientAvatar photoUrl={candidate.patient.photoUrl} name={patientName} size="md" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">{patientName}</p>
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        PRN {candidate.patient.prn || 'Not set'}
                      </p>
                    </div>
                    {isOverdue && (
                      <span
                        className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
                        title={`Follow-up overdue by ${daysOverdue} days`}
                      >
                        {daysOverdue} days
                      </span>
                    )}
                  </div>
                  <p className="break-words text-xs text-slate-600 dark:text-slate-300">
                    {phoneText || 'No mobile number'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isOverdue ? 'Due ' : 'Registered '}{formatMessageDate(candidate.anchorDate)}
                  </p>
                  <div className="pt-0.5">
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${actionTone(actionLabel)}`}>
                      {actionLabel}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
};
