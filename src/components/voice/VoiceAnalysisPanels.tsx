import React from 'react';
import { Check, RotateCcw } from 'lucide-react';
import type {
  RemedyComparison,
  RubricGroup,
  UnmatchedItem,
  VoiceAnalysisRecord,
} from '../../services/voiceConsultationService';
import { groupRubricRoleLabel } from '../../utils/voiceTurns';

export type SynthesisPanelState = 'applied' | 'proposed' | 'empty';

interface CaseSynthesisPanelProps {
  analysis: VoiceAnalysisRecord | null;
  synthesisState: SynthesisPanelState | null;
  currentSummary: string;
  outdated: boolean;
  busy: boolean;
  canReplace: boolean;
  onReplace: () => void;
}

interface SuggestedRubricsPanelProps {
  hasAnalysis: boolean;
  groups: RubricGroup[];
  selectedRubricIds: number[];
  repertoryUnavailable: boolean;
  outdated: boolean;
  busy: boolean;
  recalculating: boolean;
  recalcError: string;
  onToggleRubric: (id: number) => void;
  onRetryRecalc: () => void;
}

interface RemedyComparisonPanelProps {
  hasAnalysis: boolean;
  repertoryUnavailable: boolean;
  selectedRubricIds: number[];
  comparison: RemedyComparison | null;
  outdated: boolean;
  busy: boolean;
  recalculating: boolean;
  recalcError: string;
  onRetryRecalc: () => void;
}

interface UnmatchedPanelProps {
  hasAnalysis: boolean;
  items: UnmatchedItem[];
}

const cardClass = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3';
const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-800 px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 dark:bg-teal-700 dark:hover:bg-teal-600 dark:focus-visible:ring-teal-400 dark:focus-visible:ring-offset-slate-900';
const secondaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-sm font-semibold text-slate-800 dark:text-slate-200 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:focus-visible:ring-teal-400';
const alertClass = 'rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-900 dark:text-rose-200';
const amberAlertClass = 'rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-sm text-amber-900 dark:text-amber-200';

const EmptyAnalysis: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-6 text-center text-sm text-slate-600 dark:text-slate-300">
    {children}
  </div>
);

const RecalcStatus: React.FC<{
  recalculating: boolean;
  recalcError: string;
  outdated: boolean;
  busy: boolean;
  onRetryRecalc: () => void;
}> = ({ recalculating, recalcError, outdated, busy, onRetryRecalc }) => (
  <>
    {recalculating && (
      <p role="status" className="text-xs font-medium text-teal-800 dark:text-teal-300">
        Recalculating remedy comparison...
      </p>
    )}
    {recalcError && (
      <div role="alert" className={`${alertClass} flex flex-wrap items-center justify-between gap-3`}>
        <p className="min-w-0 break-words">Remedy comparison could not be recalculated. Try again.</p>
        <button
          type="button"
          onClick={onRetryRecalc}
          disabled={recalculating || outdated || busy}
          className={secondaryButton}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Try again</span>
        </button>
      </div>
    )}
  </>
);

export const CaseSynthesisPanel: React.FC<CaseSynthesisPanelProps> = ({
  analysis,
  synthesisState,
  currentSummary,
  outdated,
  busy,
  canReplace,
  onReplace,
}) => {
  if (!analysis) {
    return (
      <EmptyAnalysis>
        No case analysis yet. Review the transcript, then press Analyse Case.
      </EmptyAnalysis>
    );
  }

  const generated = String(analysis.analysis?.caseSynthesis ?? '').trim();
  const current = String(currentSummary ?? '').trim();
  const currentDiffers = current !== generated;
  const note = (
    <p className="text-xs text-slate-600 dark:text-slate-400">
      Only Case Synthesis is filled. Other clinical fields stay as you wrote them.
    </p>
  );

  if (!generated || synthesisState === 'empty') {
    return (
      <div className={`${cardClass} space-y-3`}>
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Case Synthesis</h3>
        <p role="alert" className={amberAlertClass}>
          No Case Synthesis was returned for this analysis. Your existing Case Synthesis was not changed.
        </p>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3">
          <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Current Case Synthesis</h4>
          <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-800 dark:text-slate-200">
            {current || 'Case Synthesis is empty.'}
          </p>
        </div>
        {note}
      </div>
    );
  }

  const isProposed = synthesisState === 'proposed' || (synthesisState === null && currentDiffers);
  const stateLabel = isProposed ? 'Proposed replacement' : 'Applied to Case Synthesis';

  return (
    <div className={`${cardClass} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Case Synthesis</h3>
        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
            isProposed
              ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
              : 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200'
          }`}
        >
          {!isProposed && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{stateLabel}</span>
        </span>
      </div>

      <p className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-900 dark:text-slate-100">
        {generated}
      </p>

      {currentDiffers && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3">
          <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Current Case Synthesis</h4>
          <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-800 dark:text-slate-200">
            {current || 'Case Synthesis is empty.'}
          </p>
        </div>
      )}

      {isProposed && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onReplace}
            disabled={!canReplace || outdated || busy}
            title={outdated ? 'Analyse Case again before replacing Case Synthesis.' : busy ? 'Wait for the current step to finish.' : undefined}
            className={primaryButton}
          >
            <span>Replace Case Synthesis</span>
          </button>
        </div>
      )}

      {note}
    </div>
  );
};

export const SuggestedRubricsPanel: React.FC<SuggestedRubricsPanelProps> = ({
  hasAnalysis,
  groups,
  selectedRubricIds,
  repertoryUnavailable,
  outdated,
  busy,
  recalculating,
  recalcError,
  onToggleRubric,
  onRetryRecalc,
}) => {
  if (!hasAnalysis) {
    return (
      <EmptyAnalysis>
        No case analysis yet. Review the transcript, then press Analyse Case to get rubric suggestions.
      </EmptyAnalysis>
    );
  }

  if (repertoryUnavailable) {
    return (
      <div className={amberAlertClass}>
        Rubric matching is unavailable right now. Case Synthesis is still shown.
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="space-y-3">
        <RecalcStatus
          recalculating={recalculating}
          recalcError={recalcError}
          outdated={outdated}
          busy={busy}
          onRetryRecalc={onRetryRecalc}
        />
        <EmptyAnalysis>
          No rubric suggestions were found. Check Unmatched / Unclear for items that could not be matched.
        </EmptyAnalysis>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <RecalcStatus
        recalculating={recalculating}
        recalcError={recalcError}
        outdated={outdated}
        busy={busy}
        onRetryRecalc={onRetryRecalc}
      />
      {groups.map((group, groupIndex) => {
        const matches = Array.isArray(group.matches) ? group.matches : [];
        const turnIds = Array.isArray(group.turnIds) ? group.turnIds : [];
        return (
          <article key={`${group.observationId}-${groupIndex}`} className={cardClass}>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-start gap-2">
                <h3 className="min-w-0 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {group.symptom}
                </h3>
                {group.uncertain && (
                  <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                    Needs review: uncertain
                  </span>
                )}
              </div>
              {group.quote && (
                <blockquote className="border-l-2 border-slate-300 dark:border-slate-700 pl-3 text-sm text-slate-700 dark:text-slate-300">
                  <span className="break-words">"{group.quote}"</span>{' '}
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    ({groupRubricRoleLabel(group.role)})
                  </span>
                </blockquote>
              )}
              {turnIds.length > 0 && (
                <p className="break-words text-xs text-slate-600 dark:text-slate-400">
                  Turn references: {turnIds.join(', ')}
                </p>
              )}
            </div>

            {matches.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">No matching rubric found.</p>
            ) : (
              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Choose rubric matches for this symptom
                </legend>
                {matches.map((match, matchIndex) => {
                  const checked = selectedRubricIds.includes(match.id);
                  const checkboxId = `voice-rubric-${groupIndex}-${matchIndex}-${match.id}`;
                  return (
                    <label
                      key={`${match.id}-${matchIndex}`}
                      htmlFor={checkboxId}
                      className={`flex min-h-11 items-start gap-3 rounded-lg border p-3 transition-colors ${
                        checked
                          ? 'border-teal-600 bg-teal-50/60 dark:border-teal-500 dark:bg-teal-950/30'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40'
                      } ${outdated || busy ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
                    >
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={checked}
                        disabled={outdated || busy}
                        onChange={() => onToggleRubric(match.id)}
                        className="mt-1 h-4 w-4 shrink-0 accent-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:focus-visible:ring-teal-400"
                      />
                      <span className="min-w-0 space-y-1 text-sm">
                        <span className="block break-words font-semibold text-slate-900 dark:text-slate-100">
                          {match.full_path}
                        </span>
                        <span className="block break-words text-xs text-slate-700 dark:text-slate-300">{match.source}</span>
                        <span className="block text-xs text-slate-700 dark:text-slate-300">{`Rubric ID ${match.id}`}</span>
                        <span className="block text-xs text-slate-700 dark:text-slate-300">
                          {`Remedies: ${match.remedy_count}`}
                        </span>
                        {match.evidence && (
                          <span className="block break-words text-xs text-slate-600 dark:text-slate-400">
                            {`Evidence: ${match.evidence}`}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}
          </article>
        );
      })}
    </div>
  );
};

export const RemedyComparisonPanel: React.FC<RemedyComparisonPanelProps> = ({
  hasAnalysis,
  repertoryUnavailable,
  selectedRubricIds,
  comparison,
  outdated,
  busy,
  recalculating,
  recalcError,
  onRetryRecalc,
}) => {
  if (!hasAnalysis) {
    return (
      <EmptyAnalysis>
        No case analysis yet. Review the transcript, then press Analyse Case to compare remedies.
      </EmptyAnalysis>
    );
  }

  if (repertoryUnavailable) {
    return (
      <div className={amberAlertClass}>
        Remedy comparison is unavailable right now. Case Synthesis is still shown.
      </div>
    );
  }

  if (selectedRubricIds.length === 0) {
    return (
      <EmptyAnalysis>
        Select at least one suggested rubric to compare remedies.
      </EmptyAnalysis>
    );
  }

  const rows = comparison && Array.isArray(comparison.rows) ? comparison.rows : [];

  if (!comparison) {
    return (
      <div className="space-y-3">
        <RecalcStatus
          recalculating={recalculating}
          recalcError={recalcError}
          outdated={outdated}
          busy={busy}
          onRetryRecalc={onRetryRecalc}
        />
        {!recalculating && !recalcError && (
          <div className={`${cardClass} space-y-3`}>
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Remedy comparison has not been calculated for this selection.
            </p>
            <button
              type="button"
              onClick={onRetryRecalc}
              disabled={outdated || recalculating || busy}
              className={primaryButton}
            >
              <span>Calculate remedy comparison</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <RecalcStatus
        recalculating={recalculating}
        recalcError={recalcError}
        outdated={outdated}
        busy={busy}
        onRetryRecalc={onRetryRecalc}
      />
      {rows.length === 0 ? (
        <EmptyAnalysis>
          No remedy rows were returned for the selected rubrics.
        </EmptyAnalysis>
      ) : (
        <ol className="space-y-3">
          {rows.map(row => (
            <li key={row.remedyId} className={cardClass}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="min-w-0 break-words text-sm font-bold text-slate-900 dark:text-slate-100">
                  {row.name}{row.abbrev ? ` (${row.abbrev})` : ''}
                </h3>
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Coverage: <span className="tabular-nums">{`${row.coverage}/${row.totalSelected}`}</span>
                </p>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                Weighted score: <span className="tabular-nums">{`${row.weightedScore}`}</span>
              </p>
              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Contributing rubrics</p>
                <ul className="mt-1 space-y-1">
                  {(Array.isArray(row.contributions) ? row.contributions : []).map((item, index) => (
                    <li key={`${item.rubricId}-${index}`} className="break-words text-xs text-slate-700 dark:text-slate-300">
                      {`${item.fullPath} (Grade ${item.grade})`}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="text-xs text-slate-600 dark:text-slate-400">
        Draft for doctor review from verified repertory grades. No potency, dosage or prescription is suggested.
      </p>
    </div>
  );
};

export const UnmatchedPanel: React.FC<UnmatchedPanelProps> = ({ hasAnalysis, items }) => {
  if (!hasAnalysis) {
    return (
      <EmptyAnalysis>
        No case analysis yet. Review the transcript, then press Analyse Case to see unmatched or unclear items.
      </EmptyAnalysis>
    );
  }

  if (items.length === 0) {
    return (
      <EmptyAnalysis>
        No unmatched items.
      </EmptyAnalysis>
    );
  }

  return (
    <ul className="space-y-3">
      {items.map((item, index) => (
        <li key={`${item.text}-${index}`} className={cardClass}>
          <p className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">{item.text}</p>
          {item.quote && (
            <blockquote className="border-l-2 border-slate-300 dark:border-slate-700 pl-3 text-sm text-slate-700 dark:text-slate-300">
              <span className="break-words">"{item.quote}"</span>
            </blockquote>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            {item.role && item.role.trim() !== '' && (
              <span>Speaker: {groupRubricRoleLabel(item.role)}</span>
            )}
            <span className="break-words">Reason: {item.reason}</span>
          </div>
        </li>
      ))}
    </ul>
  );
};
