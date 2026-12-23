import React from 'react';
import { Check } from 'lucide-react';
import type { VoiceTurn, VoiceTurnRole } from '../../services/voiceConsultationService';
import {
  VOICE_ROLE_OPTIONS,
  applySpeakerRole,
  formatTurnTime,
  sameTurns,
  speakerIdentityLabel,
  speakerLabel,
  updateTurnRole,
  updateTurnText,
} from '../../utils/voiceTurns';

interface Props {
  turns: VoiceTurn[];
  originalTurns: VoiceTurn[];
  dirty: boolean;
  isSaving: boolean;
  isAnalysing: boolean;
  canSave: boolean;
  canAnalyse: boolean;
  saveError: string;
  onChange: (turns: VoiceTurn[]) => void;
  onSave: () => void;
  onAnalyse: () => void;
}

const fieldClass = 'min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:focus-visible:ring-teal-400';
const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-800 px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 dark:bg-teal-700 dark:hover:bg-teal-600 dark:focus-visible:ring-teal-400 dark:focus-visible:ring-offset-slate-900';
const boxClass = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2';
const noticeErrorClass = 'rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-sm text-rose-900 dark:text-rose-200';

export const VoiceTranscriptReview: React.FC<Props> = ({
  turns,
  originalTurns,
  dirty,
  isSaving,
  isAnalysing,
  canSave,
  canAnalyse,
  saveError,
  onChange,
  onSave,
  onAnalyse,
}) => {
  const handleRoleChange = (turn: VoiceTurn, role: VoiceTurnRole) => {
    const roleLabel = VOICE_ROLE_OPTIONS.find(option => option.value === role)?.label ?? 'Unknown';
    const speakerHasOtherTurns = turns.some(other => other.id !== turn.id && other.speakerId === turn.speakerId);
    if (speakerHasOtherTurns) {
      const changeAll = window.confirm(
        `Change every turn from ${speakerIdentityLabel(turn.speakerId)} to ${roleLabel}? Press Cancel to change only this turn.`,
      );
      onChange(changeAll ? applySpeakerRole(turns, turn.speakerId, role) : updateTurnRole(turns, turn.id, role));
      return;
    }
    onChange(updateTurnRole(turns, turn.id, role));
  };

  const originalDiffers = !sameTurns(turns, originalTurns);

  return (
    <section aria-labelledby="voice-transcript-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl space-y-1">
          <h3 id="voice-transcript-heading" className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Speaker-wise transcript
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Roles are not guessed. Choose who is speaking, edit any words that came out wrong, and save your review.
          </p>
          <p
            role="status"
            className={`text-xs font-medium ${dirty ? 'text-amber-800 dark:text-amber-300' : 'text-teal-800 dark:text-teal-300'}`}
          >
            {dirty ? 'Unsaved changes' : 'Saved'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onSave}
            disabled={!canSave || isSaving || isAnalysing}
            className={primaryButton}
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            <span>{isSaving ? 'Saving transcript...' : 'Save transcript'}</span>
          </button>
          <button
            type="button"
            onClick={onAnalyse}
            disabled={!canAnalyse || isSaving || isAnalysing}
            className={primaryButton}
          >
            <span>{isAnalysing ? 'Analysing case...' : 'Analyse Case'}</span>
          </button>
        </div>
      </div>

      {saveError && (
        <p role="alert" className={noticeErrorClass}>
          {saveError}
        </p>
      )}

      {turns.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-6 text-center text-sm text-slate-600 dark:text-slate-300">
          No transcript turns are saved yet. Record the consultation to create a speaker-wise transcript.
        </div>
      ) : (
        <ol className="space-y-3">
          {turns.map((turn, index) => {
            const time = formatTurnTime(turn.startMs);
            const primary = speakerLabel(turn);
            const identity = speakerIdentityLabel(turn.speakerId);
            const selectId = `voice-turn-role-${index}`;
            const textId = `voice-turn-text-${index}`;
            return (
              <li key={`${turn.id}-${index}`} className={boxClass}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">{primary}</span>
                    {identity !== primary && (
                      <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                        {identity}
                      </span>
                    )}
                    {time && (
                      <span className="text-xs tabular-nums text-slate-600 dark:text-slate-400">{time}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor={selectId} className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Role
                    </label>
                    <select
                      id={selectId}
                      value={turn.role}
                      onChange={event => handleRoleChange(turn, event.target.value as VoiceTurnRole)}
                      className={`${fieldClass} cursor-pointer`}
                    >
                      {VOICE_ROLE_OPTIONS.map(option => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <label htmlFor={textId} className="sr-only">
                  Words for turn {index + 1}, {primary}
                </label>
                <textarea
                  id={textId}
                  value={turn.text}
                  onChange={event => onChange(updateTurnText(turns, turn.id, event.target.value))}
                  rows={2}
                  spellCheck={false}
                  className="min-h-11 w-full resize-y rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:focus-visible:ring-teal-400"
                />
              </li>
            );
          })}
        </ol>
      )}

      {originalDiffers && (
        <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3">
          <summary className="min-h-11 cursor-pointer rounded-md text-sm font-medium text-slate-800 dark:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:focus-visible:ring-teal-400">
            Show original transcription
          </summary>
          <div className="mt-2">
            {originalTurns.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">No original turns were saved.</p>
            ) : (
              <ol className="space-y-2">
                {originalTurns.map((turn, index) => (
                  <li key={`original-${turn.id}-${index}`} className="break-words text-sm text-slate-700 dark:text-slate-300">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{speakerLabel(turn)}:</span>{' '}
                    <span className="whitespace-pre-wrap">{turn.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </details>
      )}
    </section>
  );
};
