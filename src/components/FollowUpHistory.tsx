import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Pill,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import type { PrescriptionItem } from '../types';
import { formatAge } from '../utils/age';
import { formatFullName } from '../utils/names';
import { NOT_RECORDED, earlierVisits, isCompletedVisit, recordedText } from '../utils/visitHistory';
import { menstrualSummary } from '../utils/menstrual';
import { MenstrualSummary } from './MenstrualSummary';
import { useDialogFocus } from '../hooks/useDialogFocus';
import {
  adjacentHistoryVisits,
  defaultHistoryYear,
  filterHistoryVisits,
  followUpFee,
  followUpMetrics,
  followUpNotes,
  fullVisitDate,
  historyFooterText,
  historyPosition,
  historyYears,
  latestHistoryVisitId,
  shortVisitDate,
  visitLabel,
  visitYear,
  type HistorySort,
} from '../utils/followUpHistory';
import './followUpHistory.css';

const MONTHS = [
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

export interface FollowUpHistoryProps {
  isOpen: boolean;
  onClose: () => void;
  onNewFollowUp: () => void;
  onRepeatRemedy?: (rx: {
    medicineName: string;
    potency: string;
    prescription: string;
    tips: string;
    days: number;
    yesGenericName?: string;
  }) => void;
}

/**
 * Full-screen follow-up history for the open patient. It lists the visits that came before the open
 * one and opens a read-only complete case for any selected visit. All data comes from ClinicContext.
 */
export const FollowUpHistory: React.FC<FollowUpHistoryProps> = ({
  isOpen,
  onClose,
  onNewFollowUp,
  onRepeatRemedy,
}) => {
  const { currentVisit, selectedPatient, visits } = useClinic();

  const history = selectedPatient ? earlierVisits(visits, selectedPatient.id, currentVisit) : [];
  const isActive = isOpen && !!selectedPatient;

  const [year, setYear] = useState<number>(() => defaultHistoryYear(history));
  const [month, setMonth] = useState<number | 'all'>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<HistorySort>('newest');
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const [caseVisitId, setCaseVisitId] = useState<string | null>(null);
  const [copiedToast, setCopiedToast] = useState<string | null>(null);
  const [scrollUi, setScrollUi] = useState({ overflowing: false, thumbHeight: 0, thumbTop: 0 });

  const tableBodyRef = useRef<HTMLDivElement | null>(null);
  const scrollRailRef = useRef<HTMLDivElement | null>(null);
  const scrollThumbRef = useRef<HTMLDivElement | null>(null);
  const rowEls = useRef<Map<string, HTMLDivElement>>(new Map());
  const savedScrollTop = useRef(0);
  const railDragRef = useRef<{ startLocalY: number; startTop: number } | null>(null);
  const openCaseBtnRef = useRef<HTMLButtonElement | null>(null);
  const caseCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasCaseOpenRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const visibleVisits = filterHistoryVisits(history, { year, month, query, sort });
  const visibleKey = visibleVisits.map(visit => visit.id).join('\u0001');
  const activeVisit = visibleVisits.find(visit => visit.id === selectedVisitId) ?? visibleVisits[0] ?? null;
  const caseVisit = caseVisitId ? history.find(visit => visit.id === caseVisitId) ?? null : null;
  const caseVisitOpenId = caseVisit?.id ?? null;
  const screenOpen = isActive && !caseVisit;

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearToastTimer(), [clearToastTimer]);

  const closeCase = () => {
    clearToastTimer();
    setCopiedToast(null);
    setCaseVisitId(null);
  };

  const handleDismiss = () => {
    if (caseVisit) {
      closeCase();
      return;
    }
    onClose();
  };

  const focusRef = useDialogFocus<HTMLDivElement>(isActive, handleDismiss);

  // A fresh opening or a different patient starts from clean filters and the newest visit.
  useLayoutEffect(() => {
    clearToastTimer();
    setCopiedToast(null);
    setCaseVisitId(null);
    if (!isActive) return;
    const freshHistory = selectedPatient ? earlierVisits(visits, selectedPatient.id, currentVisit) : [];
    setYear(defaultHistoryYear(freshHistory));
    setMonth('all');
    setQuery('');
    setSort('newest');
    setSelectedVisitId(null);
    savedScrollTop.current = 0;
    railDragRef.current = null;
    // Reset only on open or patient change, not when visits refresh in the background.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, selectedPatient?.id, clearToastTimer]);

  // Keep the selection inside the visible list; filters that hide the selected visit select the first visible one.
  useEffect(() => {
    if (!isActive) return;
    if (visibleVisits.length === 0) {
      if (selectedVisitId !== null) setSelectedVisitId(null);
      return;
    }
    if (!selectedVisitId || !visibleVisits.some(visit => visit.id === selectedVisitId)) {
      setSelectedVisitId(visibleVisits[0].id);
    }
    // visibleKey represents the visible visit list for this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, visibleKey, selectedVisitId]);

  const updateScrollRail = useCallback(() => {
    const body = tableBodyRef.current;
    if (!body) {
      setScrollUi(prev => (
        prev.overflowing || prev.thumbHeight !== 0 || prev.thumbTop !== 0
          ? { overflowing: false, thumbHeight: 0, thumbTop: 0 }
          : prev
      ));
      return;
    }
    const maxScroll = body.scrollHeight - body.clientHeight;
    const overflowing = maxScroll > 1;
    if (!overflowing) {
      setScrollUi(prev => (
        prev.overflowing || prev.thumbHeight !== 0 || prev.thumbTop !== 0
          ? { overflowing: false, thumbHeight: 0, thumbTop: 0 }
          : prev
      ));
      return;
    }
    const rail = scrollRailRef.current;
    const trackHeight = rail && rail.clientHeight > 0 ? rail.clientHeight : 0;
    if (trackHeight === 0) {
      setScrollUi(prev => (prev.overflowing ? prev : { overflowing: true, thumbHeight: 0, thumbTop: 0 }));
      return;
    }
    const ratio = body.clientHeight / body.scrollHeight;
    const thumbHeight = Math.max(36, Math.round(trackHeight * ratio));
    const maxTop = Math.max(1, trackHeight - thumbHeight);
    const thumbTop = Math.max(0, Math.min(maxTop, Math.round((body.scrollTop / maxScroll) * maxTop)));
    setScrollUi(prev => (
      prev.overflowing && prev.thumbHeight === thumbHeight && prev.thumbTop === thumbTop
        ? prev
        : { overflowing: true, thumbHeight, thumbTop }
    ));
  }, []);

  // Re-measure the rows, scrollbar and scroll position whenever the history view mounts or its rows change.
  useLayoutEffect(() => {
    if (!screenOpen) return;
    const body = tableBodyRef.current;
    if (!body) return;
    body.scrollTop = savedScrollTop.current;
    updateScrollRail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenOpen, visibleKey, year, month, query, sort, scrollUi.overflowing, updateScrollRail]);

  useEffect(() => {
    if (!screenOpen) return;
    const body = tableBodyRef.current;
    const handleResize = () => updateScrollRail();
    updateScrollRail();
    window.addEventListener('resize', handleResize);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleResize);
      if (body) observer.observe(body);
      if (body?.parentElement) observer.observe(body.parentElement);
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [screenOpen, updateScrollRail]);

  // Keep the app behind the full-screen history still while it is open.
  useEffect(() => {
    if (!isActive) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isActive]);

  // Opening the complete case focuses its close button; closing it returns focus to Open Case.
  useEffect(() => {
    const open = !!caseVisitOpenId;
    if (open) {
      caseCloseBtnRef.current?.focus();
    } else if (wasCaseOpenRef.current) {
      openCaseBtnRef.current?.focus();
    }
    wasCaseOpenRef.current = open;
  }, [caseVisitOpenId]);

  if (!isOpen || !selectedPatient) return null;

  const selectedName = formatFullName(selectedPatient, { withTitle: false }) || 'Patient';
  const ageText = formatAge(selectedPatient) || 'Not set';
  const latestId = latestHistoryVisitId(history);
  const yearTotal = history.filter(visit => visitYear(visit.date) === year).length;
  const yearOptions = historyYears(history);
  const defaultYear = defaultHistoryYear(history);
  if (!yearOptions.includes(defaultYear)) yearOptions.push(defaultYear);
  if (!yearOptions.includes(year)) yearOptions.push(year);
  yearOptions.sort((a, b) => b - a);

  const activeMetrics = activeVisit ? followUpMetrics(activeVisit.vitals) : [];
  const activeNotes = activeVisit
    ? followUpNotes(activeVisit)
    : { chief: NOT_RECORDED, associated: NOT_RECORDED, synthesis: NOT_RECORDED };
  const activeTime = activeVisit ? recordedText(activeVisit.time) : '';
  const activeFee = activeVisit ? followUpFee(activeVisit.feesCharged) : null;
  const activePosition = activeVisit ? historyPosition(history, activeVisit.id) : { position: 0, total: 0 };
  const activeAdjacent = activeVisit
    ? adjacentHistoryVisits(visibleVisits, activeVisit.id)
    : { olderId: null, newerId: null };
  const activeDate = activeVisit ? fullVisitDate(activeVisit.date) || NOT_RECORDED : '';
  const filtered = month !== 'all' || query.trim() !== '';
  const footerText = historyFooterText(visibleVisits.length, yearTotal, filtered, scrollUi.overflowing);

  const caseMetrics = caseVisit ? followUpMetrics(caseVisit.vitals) : [];
  const caseNotes = caseVisit
    ? followUpNotes(caseVisit)
    : { chief: NOT_RECORDED, associated: NOT_RECORDED, synthesis: NOT_RECORDED };
  const caseTime = caseVisit ? recordedText(caseVisit.time) : '';
  const caseToken = caseVisit ? recordedText(caseVisit.opdNo) : '';
  const caseTranscript = caseVisit
    ? recordedText(caseVisit.caseHistory?.audioTranscript || caseVisit.audioTranscript)
    : '';
  const caseReview = caseVisit ? (caseVisit.caseHistory?.remediesAndReviewCase || caseVisit.doctorNotes) : '';
  const caseMenstrual = caseVisit ? menstrualSummary(caseVisit.physicalGenerals?.menstrual) : null;
  const caseRx = caseVisit?.prescriptions || [];
  const caseSymptoms = caseVisit?.symptoms || [];

  const resetTableScroll = () => {
    savedScrollTop.current = 0;
    const body = tableBodyRef.current;
    if (body) body.scrollTop = 0;
  };

  const handleQueryChange = (value: string) => {
    resetTableScroll();
    setQuery(value);
  };

  const handleYearChange = (value: number) => {
    resetTableScroll();
    setYear(value);
  };

  const handleMonthChange = (value: string) => {
    resetTableScroll();
    setMonth(value === 'all' ? 'all' : Number(value));
  };

  const handleSortChange = (value: string) => {
    resetTableScroll();
    setSort(value === 'oldest' ? 'oldest' : 'newest');
  };

  const handleClearFilters = () => {
    resetTableScroll();
    setMonth('all');
    setQuery('');
    setSort('newest');
  };

  const handleTableScroll = () => {
    const body = tableBodyRef.current;
    if (body) savedScrollTop.current = body.scrollTop;
    updateScrollRail();
  };

  const revealVisitRow = (id: string) => {
    const body = tableBodyRef.current;
    const row = rowEls.current.get(id);
    if (!body || !row) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    const viewTop = body.scrollTop;
    const viewBottom = viewTop + body.clientHeight;
    if (top < viewTop) body.scrollTop = top;
    else if (bottom > viewBottom) body.scrollTop = bottom - body.clientHeight;
    savedScrollTop.current = body.scrollTop;
    updateScrollRail();
  };

  const handleSelectVisit = (id: string, reveal = false) => {
    if (!visibleVisits.some(visit => visit.id === id)) return;
    setSelectedVisitId(id);
    if (reveal) revealVisitRow(id);
  };

  const handleOpenCase = () => {
    if (activeVisit) setCaseVisitId(activeVisit.id);
  };

  const handleRepeatRx = (rx: PrescriptionItem) => {
    if (!onRepeatRemedy) return;
    onRepeatRemedy({
      medicineName: rx.medicineName,
      potency: rx.potency,
      prescription: rx.prescription,
      tips: rx.tips,
      days: rx.days,
      yesGenericName: rx.yesGenericName,
    });
    const medLabel = [rx.medicineName, rx.potency]
      .map(part => String(part ?? '').trim())
      .filter(Boolean)
      .join(' ');
    clearToastTimer();
    setCopiedToast(`Copied ${medLabel || 'remedy'} to prescription builder!`);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setCopiedToast(null);
    }, 3000);
  };

  const setScrollFromThumbTop = (top: number) => {
    const body = tableBodyRef.current;
    const rail = scrollRailRef.current;
    const thumb = scrollThumbRef.current;
    if (!body || !rail || !thumb) return;
    const maxScroll = body.scrollHeight - body.clientHeight;
    const maxTop = Math.max(1, rail.clientHeight - thumb.offsetHeight);
    body.scrollTop = maxScroll * (top / maxTop);
    savedScrollTop.current = body.scrollTop;
    updateScrollRail();
  };

  const handleRailPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const rail = scrollRailRef.current;
    const thumb = scrollThumbRef.current;
    if (!rail || !thumb || !scrollUi.overflowing) return;
    const railRect = rail.getBoundingClientRect();
    const railScale = railRect.height > 0 ? railRect.height / rail.clientHeight : 1;
    const thumbHeight = thumb.offsetHeight;
    const maxTop = Math.max(1, rail.clientHeight - thumbHeight);
    const localY = (event.clientY - railRect.top) / railScale;
    let startTop: number;
    if (event.target === thumb) {
      startTop = thumb.offsetTop;
    } else {
      startTop = Math.min(maxTop, Math.max(0, localY - thumbHeight / 2));
      setScrollFromThumbTop(startTop);
    }
    railDragRef.current = { startLocalY: localY, startTop };
    try {
      rail.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events may not support pointer capture.
    }
    event.preventDefault();
  };

  const handleRailPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = railDragRef.current;
    const rail = scrollRailRef.current;
    const thumb = scrollThumbRef.current;
    if (!drag || !rail || !thumb) return;
    const railRect = rail.getBoundingClientRect();
    const railScale = railRect.height > 0 ? railRect.height / rail.clientHeight : 1;
    const localY = (event.clientY - railRect.top) / railScale;
    const maxTop = Math.max(1, rail.clientHeight - thumb.offsetHeight);
    const nextTop = Math.min(maxTop, Math.max(0, drag.startTop + (localY - drag.startLocalY)));
    setScrollFromThumbTop(nextTop);
  };

  const handleRailPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!railDragRef.current) return;
    railDragRef.current = null;
    try {
      scrollRailRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture was already released.
    }
  };

  const handleLayerClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) closeCase();
  };

  return (
    <div
      ref={focusRef}
      className={`fuh-layer ${caseVisit ? 'fuh-layer-modal' : 'fuh-layer-screen'}`}
      tabIndex={-1}
      onClick={caseVisit ? handleLayerClick : undefined}
    >
      {caseVisit ? (
        <div className="fuh-modal" role="dialog" aria-modal="true" aria-labelledby="fuh-case-title">
          <div className="fuh-modal-head">
            <div className="fuh-modal-head-text">
              <h2 className="fuh-modal-title" id="fuh-case-title">
                {visitLabel(caseVisit)} · Complete case
              </h2>
              <p className="fuh-modal-meta">
                {formatFullName(selectedPatient)} · PRN {selectedPatient.prn}
              </p>
            </div>
            <div className="fuh-modal-head-right">
              <span className={`fuh-status${isCompletedVisit(caseVisit) ? ' is-complete' : ''}`}>
                {isCompletedVisit(caseVisit) ? 'Completed' : `Not completed (${caseVisit.status})`}
              </span>
              <button
                ref={caseCloseBtnRef}
                type="button"
                className="fuh-modal-close"
                aria-label="Close complete case"
                onClick={closeCase}
              >
                <X size={16} strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="fuh-modal-body">
            <dl className="fuh-case-meta">
              <div className="fuh-case-meta-item">
                <dt>Date</dt>
                <dd>{fullVisitDate(caseVisit.date) || NOT_RECORDED}</dd>
              </div>
              <div className="fuh-case-meta-item">
                <dt>Time</dt>
                <dd>{caseTime || NOT_RECORDED}</dd>
              </div>
              <div className="fuh-case-meta-item">
                <dt>Token</dt>
                <dd>{caseToken || NOT_RECORDED}</dd>
              </div>
              <div className="fuh-case-meta-item">
                <dt>Status</dt>
                <dd>{caseVisit.status || NOT_RECORDED}</dd>
              </div>
            </dl>

            <section className="fuh-modal-section" aria-label="Measurements">
              <h4 className="fuh-case-heading">Measurements</h4>
              <div className="fuh-metrics fuh-case-metrics">
                {caseMetrics.map(metric => (
                  <div key={metric.key} className={`fuh-metric${metric.recorded ? '' : ' is-empty'}`}>
                    <span className="fuh-metric-label">{metric.label}</span>
                    <div className="fuh-metric-value-row">
                      <span className="fuh-metric-value">{metric.value}</span>
                      {metric.recorded && metric.unit && <span className="fuh-metric-unit">{metric.unit}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="fuh-modal-section" aria-label="Chief complaint">
              <h4 className="fuh-case-heading">Chief complaint</h4>
              <p className={`fuh-case-text${caseNotes.chief === NOT_RECORDED ? ' is-empty' : ''}`}>
                {caseNotes.chief}
              </p>
            </section>

            <section className="fuh-modal-section" aria-label="Associated complaints">
              <h4 className="fuh-case-heading">Associated complaints</h4>
              <p className={`fuh-case-text${caseNotes.associated === NOT_RECORDED ? ' is-empty' : ''}`}>
                {caseNotes.associated}
              </p>
            </section>

            {caseSymptoms.length > 0 && (
              <section className="fuh-modal-section" aria-label="Symptoms recorded">
                <h4 className="fuh-case-heading">Symptoms recorded</h4>
                <div className="fuh-symptom-list">
                  {caseSymptoms.map((symptom, index) => (
                    <div className="fuh-symptom-item" key={symptom.id || index}>
                      <span className="fuh-symptom-location">{symptom.location}: </span>
                      <span>{symptom.sensation}</span>
                      {recordedText(symptom.modalities) && (
                        <div className="fuh-symptom-modalities">
                          <span className="fuh-symptom-modalities-label">Modalities: </span>
                          <span>{symptom.modalities}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="fuh-modal-section" aria-label="Voice audio transcript">
              <h4 className="fuh-case-heading">
                <FileText size={15} strokeWidth={1.7} aria-hidden="true" />
                <span>Voice audio transcript</span>
              </h4>
              {caseTranscript ? (
                <p
                  tabIndex={0}
                  aria-label={`Voice audio transcript, ${visitLabel(caseVisit)}`}
                  className="fuh-case-text fuh-case-scroll"
                >
                  {caseTranscript}
                </p>
              ) : (
                <p className="fuh-case-text is-empty">{NOT_RECORDED}</p>
              )}
            </section>

            <section className="fuh-modal-section" aria-label="Case synthesis">
              <h4 className="fuh-case-heading">
                <FileText size={15} strokeWidth={1.7} aria-hidden="true" />
                <span>Case synthesis</span>
              </h4>
              {caseNotes.synthesis === NOT_RECORDED ? (
                <p className="fuh-case-text is-empty">{NOT_RECORDED}</p>
              ) : (
                <p
                  tabIndex={0}
                  aria-label={`Case synthesis, ${visitLabel(caseVisit)}`}
                  className="fuh-case-text fuh-case-scroll"
                >
                  {caseNotes.synthesis}
                </p>
              )}
            </section>

            <section className="fuh-modal-section" aria-label="Prescriptions and remedies">
              <h4 className="fuh-case-heading">
                <Pill size={15} strokeWidth={1.7} aria-hidden="true" />
                <span>Prescriptions and remedies</span>
                {caseRx.length > 0 && (
                  <span className="fuh-rx-count">
                    {caseRx.length} {caseRx.length === 1 ? 'remedy' : 'remedies'}
                  </span>
                )}
              </h4>
              {caseRx.length === 0 ? (
                <p className="fuh-case-empty">No homeopathic remedies recorded in this visit file.</p>
              ) : (
                <div className="fuh-rx-list">
                  {caseRx.map((rx, index) => (
                    <div className="fuh-rx-card" key={rx.id || index}>
                      <div className="fuh-rx-main">
                        <div className="fuh-rx-title-line">
                          <span className="fuh-rx-name">{rx.medicineName}</span>
                          {recordedText(rx.potency) && <span className="fuh-rx-potency">{rx.potency}</span>}
                        </div>
                        <dl className="fuh-rx-details">
                          {([
                            ['Dosage', rx.dosage],
                            ['Frequency', rx.prescription],
                            ['Duration', rx.days ? `${rx.days} days` : ''],
                            ['Instructions', rx.tips],
                          ] as const)
                            .filter(([, value]) => recordedText(value))
                            .map(([label, value]) => (
                              <React.Fragment key={label}>
                                <dt>{label}</dt>
                                <dd>{recordedText(value)}</dd>
                              </React.Fragment>
                            ))}
                        </dl>
                      </div>
                      {onRepeatRemedy && (
                        <button
                          type="button"
                          className="fuh-btn-repeat"
                          onClick={() => handleRepeatRx(rx)}
                          title="Repeat this remedy in current consultation prescription"
                        >
                          <Copy size={14} strokeWidth={1.7} aria-hidden="true" />
                          <span>Repeat in Current Rx</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {caseMenstrual && (
              <section className="fuh-modal-section" aria-label="Menstrual and obstetric summary">
                <div className="fuh-case-box">
                  <MenstrualSummary
                    value={caseVisit.physicalGenerals?.menstrual}
                    className="fuh-menstrual"
                  />
                </div>
              </section>
            )}

            {caseReview && (
              <section className="fuh-modal-section" aria-label="Doctor review notes">
                <h4 className="fuh-case-heading">Doctor review notes</h4>
                <div className="fuh-case-box">
                  <p className="fuh-case-text">{caseReview}</p>
                </div>
              </section>
            )}
          </div>

          <div className="fuh-modal-foot">
            <button type="button" className="fuh-btn-secondary" onClick={closeCase}>
              Close
            </button>
          </div>
        </div>
      ) : (
        <div className="fuh-screen" role="dialog" aria-modal="true" aria-labelledby="fuh-title">
          <header className="fuh-topband">
            <div className="fuh-brand-rule" aria-hidden="true" />
            <div className="fuh-masthead">
              <div className="fuh-brand">HomeOS</div>
              <div className="fuh-brand-divider" aria-hidden="true" />
              <h1 className="fuh-page-title" id="fuh-title">Follow-up history</h1>
              <button type="button" className="fuh-back" onClick={onClose}>
                <X size={16} strokeWidth={1.7} aria-hidden="true" />
                <span>Back to case</span>
              </button>
            </div>

            <div className="fuh-patient-band">
              <div className="fuh-patient-line">
                <span className="fuh-patient-name">{selectedName}</span>
                <span className="fuh-meta-dot" aria-hidden="true" />
                <span className="fuh-meta-item fuh-meta-prn">PRN {selectedPatient.prn}</span>
                <span className="fuh-meta-dot" aria-hidden="true" />
                <span className="fuh-meta-item">{ageText}</span>
                <span className="fuh-meta-dot" aria-hidden="true" />
                <span className="fuh-meta-item">{selectedPatient.gender || 'Not set'}</span>
              </div>
              <div className="fuh-visit-tally" aria-live="polite">
                <strong>{yearTotal}</strong>{' '}
                <span>{yearTotal === 1 ? 'visit' : 'visits'} in {year}</span>
              </div>
            </div>

            <div className="fuh-toolbar">
              <div className="fuh-filters">
                <label className="fuh-search-box">
                  <Search size={18} strokeWidth={1.7} aria-hidden="true" />
                  <input
                    type="text"
                    className="fuh-search-input"
                    placeholder="Search date, complaint or notes"
                    aria-label="Search date, complaint or notes"
                    autoComplete="off"
                    value={query}
                    onChange={event => handleQueryChange(event.target.value)}
                  />
                </label>

                <div className="fuh-select-wrap fuh-select-year">
                  <select
                    className="fuh-select"
                    aria-label="Year"
                    value={year}
                    onChange={event => handleYearChange(Number(event.target.value))}
                  >
                    {yearOptions.map(optionYear => (
                      <option key={optionYear} value={optionYear}>{optionYear}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" />
                </div>

                <div className="fuh-select-wrap fuh-select-month">
                  <select
                    className="fuh-select"
                    aria-label="Month"
                    value={month === 'all' ? 'all' : String(month)}
                    onChange={event => handleMonthChange(event.target.value)}
                  >
                    <option value="all">All months</option>
                    {MONTHS.map((name, index) => (
                      <option key={name} value={index + 1}>{name}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" />
                </div>
              </div>

              <button type="button" className="fuh-btn-new" onClick={onNewFollowUp}>
                <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
                <span>New follow-up</span>
              </button>
            </div>
          </header>

          <main className="fuh-workspace">
            <section className="fuh-panel fuh-history-panel" aria-labelledby="fuh-all-visits-title">
              <div className="fuh-panel-head">
                <h2 className="fuh-panel-heading" id="fuh-all-visits-title">All visits</h2>
                <div className="fuh-sort-wrap">
                  <select
                    className="fuh-sort-select"
                    aria-label="Sort visits"
                    value={sort}
                    onChange={event => handleSortChange(event.target.value)}
                  >
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                  </select>
                  <ChevronDown size={13} strokeWidth={1.6} aria-hidden="true" />
                </div>
              </div>

              <div className="fuh-table-wrap" role="table" aria-label="Past visits">
                <div className="fuh-grid fuh-table-head" role="row">
                  <div className="fuh-th fuh-th-plain" role="columnheader">Visit</div>
                  <div className="fuh-th fuh-th-plain" role="columnheader">Date</div>
                  <div className="fuh-th fuh-th-fee" role="columnheader">Fees Charged</div>
                  <div className="fuh-th fuh-col-sm" role="columnheader">Weight<span className="fuh-unit">kg</span></div>
                  <div className="fuh-th fuh-col-lg" role="columnheader">Height<span className="fuh-unit">cm</span></div>
                  <div className="fuh-th fuh-th-plain fuh-col-lg" role="columnheader">BMI</div>
                  <div className="fuh-th fuh-col-lg" role="columnheader">Pulse<span className="fuh-unit">bpm</span></div>
                  <div className="fuh-th fuh-col-sm" role="columnheader">BP<span className="fuh-unit">mmHg</span></div>
                  <div className="fuh-th fuh-col-lg" role="columnheader">Respiratory rate<span className="fuh-unit">/min</span></div>
                  <div className="fuh-th fuh-col-lg" role="columnheader">SpO₂<span className="fuh-unit">%</span></div>
                  <div className="fuh-th fuh-col-lg" role="columnheader">Random blood sugar<span className="fuh-unit">mg/dL</span></div>
                  <div className="fuh-th fuh-th-center" role="columnheader" aria-label="Selection" />
                </div>

                <div
                  className="fuh-table-body"
                  ref={tableBodyRef}
                  role="rowgroup"
                  tabIndex={0}
                  aria-label={`Visit history, ${sort === 'newest' ? 'newest' : 'oldest'} first`}
                  onScroll={handleTableScroll}
                >
                  {visibleVisits.length === 0 ? (
                    history.length === 0 ? (
                      <div className="fuh-empty-state">
                        <h3 className="fuh-empty-title">No previous visits yet</h3>
                        <p className="fuh-empty-text">
                          Earlier visits for this patient will show here after they are saved.
                        </p>
                        <button type="button" className="fuh-btn-reset" onClick={onNewFollowUp}>
                          <Plus size={15} strokeWidth={1.8} aria-hidden="true" />
                          <span>New follow-up</span>
                        </button>
                      </div>
                    ) : (
                      <div className="fuh-empty-state">
                        <h3 className="fuh-empty-title">No visits match these filters</h3>
                        <p className="fuh-empty-text">
                          Try another month or search term. Search looks at dates, complaints and case notes.
                        </p>
                        <button type="button" className="fuh-btn-reset" onClick={handleClearFilters}>
                          Clear filters
                        </button>
                      </div>
                    )
                  ) : (
                    visibleVisits.map(visit => {
                      const metrics = followUpMetrics(visit.vitals);
                      const fee = followUpFee(visit.feesCharged);
                      const isSelected = activeVisit?.id === visit.id;
                      const isLatest = visit.id === latestId;
                      return (
                        <div
                          key={visit.id}
                          ref={element => {
                            if (element) rowEls.current.set(visit.id, element);
                            else rowEls.current.delete(visit.id);
                          }}
                          className={`fuh-grid fuh-row${isSelected ? ' is-selected' : ''}`}
                          role="row"
                          aria-selected={isSelected ? 'true' : 'false'}
                          tabIndex={0}
                          onClick={() => handleSelectVisit(visit.id)}
                          onKeyDown={event => {
                            if (event.key !== 'Enter' && event.key !== ' ') return;
                            event.preventDefault();
                            handleSelectVisit(visit.id);
                          }}
                        >
                          <div className="fuh-cell fuh-visit-cell" role="cell">
                            <span className="fuh-visit-name" title={visitLabel(visit)}>{visitLabel(visit)}</span>
                            {isLatest && <span className="fuh-latest-badge">Latest</span>}
                          </div>
                          <div className="fuh-cell fuh-date-cell" role="cell">
                            {shortVisitDate(visit.date) || NOT_RECORDED}
                          </div>
                          <div className={`fuh-cell fuh-fee-cell${fee.recorded ? '' : ' is-empty'}`} role="cell">
                            {fee.value}
                          </div>
                          <div className={`fuh-cell fuh-col-sm${metrics[0].recorded ? '' : ' is-empty'}`} role="cell">
                            {metrics[0].value}
                          </div>
                          <div className={`fuh-cell fuh-col-lg${metrics[1].recorded ? '' : ' is-empty'}`} role="cell">
                            {metrics[1].value}
                          </div>
                          <div className={`fuh-cell fuh-col-lg${metrics[2].recorded ? '' : ' is-empty'}`} role="cell">
                            {metrics[2].value}
                          </div>
                          <div className={`fuh-cell fuh-col-lg${metrics[3].recorded ? '' : ' is-empty'}`} role="cell">
                            {metrics[3].value}
                          </div>
                          <div className={`fuh-cell fuh-col-sm${metrics[4].recorded ? '' : ' is-empty'}`} role="cell">
                            {metrics[4].value}
                          </div>
                          <div className={`fuh-cell fuh-col-lg${metrics[5].recorded ? '' : ' is-empty'}`} role="cell">
                            {metrics[5].value}
                          </div>
                          <div className={`fuh-cell fuh-col-lg${metrics[6].recorded ? '' : ' is-empty'}`} role="cell">
                            {metrics[6].value}
                          </div>
                          <div className={`fuh-cell fuh-col-lg${metrics[7].recorded ? '' : ' is-empty'}`} role="cell">
                            {metrics[7].value}
                          </div>
                          <div className="fuh-cell fuh-chev-cell" role="cell">
                            <ChevronRight size={14} strokeWidth={1.7} aria-hidden="true" />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div
                  className="fuh-scroll-rail"
                  ref={scrollRailRef}
                  aria-hidden="true"
                  hidden={!scrollUi.overflowing}
                  onPointerDown={handleRailPointerDown}
                  onPointerMove={handleRailPointerMove}
                  onPointerUp={handleRailPointerUp}
                  onPointerCancel={handleRailPointerUp}
                >
                  <div
                    className="fuh-scroll-thumb"
                    ref={scrollThumbRef}
                    style={scrollUi.thumbHeight > 0
                      ? { height: `${scrollUi.thumbHeight}px`, top: `${scrollUi.thumbTop}px` }
                      : undefined}
                  />
                </div>
              </div>

              <div className="fuh-panel-foot">
                <span>{footerText}</span>
              </div>
            </section>

            <aside className="fuh-panel fuh-detail-panel" aria-label="Visit details">
              {activeVisit ? (
                <>
                  <div className="fuh-detail-main">
                    <div className="fuh-detail-top">
                      <div className="fuh-detail-title-row">
                        <div className="fuh-detail-title-wrap">
                          <div className="fuh-detail-title-line">
                            <h2 className="fuh-detail-title">{visitLabel(activeVisit)}</h2>
                            {activeVisit.id === latestId && <span className="fuh-latest-badge">Latest</span>}
                          </div>
                          <p className="fuh-detail-date">
                            <span>{activeDate}</span>
                            {activeTime && <span className="fuh-detail-time"> · {activeTime}</span>}
                          </p>
                          {activeFee && (
                            <p className={`fuh-detail-fee${activeFee.recorded ? '' : ' is-empty'}`}>
                              <span className="fuh-detail-fee-label">Fees charged:</span>{' '}
                              <span className="fuh-detail-fee-value">{activeFee.value}</span>
                            </p>
                          )}
                        </div>
                        <div className="fuh-nav-group" role="group" aria-label="Visit navigation">
                          <button
                            type="button"
                            className="fuh-nav-btn"
                            aria-label="Previous visit"
                            disabled={!activeAdjacent.olderId}
                            onClick={() => {
                              if (activeAdjacent.olderId) handleSelectVisit(activeAdjacent.olderId, true);
                            }}
                          >
                            <ChevronLeft size={14} strokeWidth={1.7} aria-hidden="true" />
                          </button>
                          <span className="fuh-nav-pos" aria-live="polite">
                            {activePosition.position} of {activePosition.total}
                          </span>
                          <button
                            type="button"
                            className="fuh-nav-btn"
                            aria-label="Next visit"
                            disabled={!activeAdjacent.newerId}
                            onClick={() => {
                              if (activeAdjacent.newerId) handleSelectVisit(activeAdjacent.newerId, true);
                            }}
                          >
                            <ChevronRight size={14} strokeWidth={1.7} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="fuh-metrics" aria-label="Measurements for selected visit">
                      {activeMetrics.map(metric => (
                        <div key={metric.key} className={`fuh-metric${metric.recorded ? '' : ' is-empty'}`}>
                          <span className="fuh-metric-label">{metric.label}</span>
                          <div className="fuh-metric-value-row">
                            <span className="fuh-metric-value">{metric.value}</span>
                            {metric.recorded && metric.unit && (
                              <span className="fuh-metric-unit">{metric.unit}</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="fuh-notes">
                      {([
                        ['Chief complaint', activeNotes.chief],
                        ['Associated complaints', activeNotes.associated],
                        ['Case synthesis', activeNotes.synthesis],
                      ] as const).map(([title, text]) => (
                        <div className="fuh-note" key={title}>
                          <h3 className="fuh-note-title">{title}</h3>
                          <p className={`fuh-note-body${text === NOT_RECORDED ? ' is-empty' : ''}`}>{text}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="fuh-detail-foot">
                    <button
                      ref={openCaseBtnRef}
                      type="button"
                      className="fuh-btn-open"
                      onClick={handleOpenCase}
                    >
                      <span>Open Case</span>
                      <ArrowRight size={18} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                  </div>
                </>
              ) : (
                <div className="fuh-detail-empty">
                  <h2 className="fuh-empty-title">
                    {history.length === 0 ? 'No previous visits yet' : 'No visits match these filters'}
                  </h2>
                  <p className="fuh-empty-text">
                    {history.length === 0
                      ? 'This patient has no earlier visits to show. Start a new follow-up to begin today\'s record.'
                      : 'Adjust the search or month filter to see a visit summary.'}
                  </p>
                </div>
              )}
            </aside>
          </main>
        </div>
      )}

      {copiedToast && caseVisit && (
        <div className="fuh-toast" role="status" aria-live="polite">
          {copiedToast}
        </div>
      )}
    </div>
  );
};
