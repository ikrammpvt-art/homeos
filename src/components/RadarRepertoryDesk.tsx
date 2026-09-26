import React, { useState, useEffect, useTransition } from 'react';
import { useClinic } from '../context/ClinicContext';
import {
  fetchDatabaseStats,
  fetchAllChapters,
  searchDatabaseRubrics,
  fetchRubricsDetails,
  fetchRemedyMateriaMedica,
  fetchChapterTreeTopics,
  fetchTreeSubrubrics,
  searchRemedies,
  addCustomRubric,
  bulkImportRubrics,
  RemedySuggestion,
  NewRubricPayload,
  ChapterItem,
  RubricSearchResult,
  RubricFullDetail,
  MateriaMedicaMonograph,
  TreeTopic,
  RADAR_CLIPBOARDS,
} from '../services/repertoryService';
import { 
  Search, 
  Plus, 
  Trash2, 
  Check, 
  Layers, 
  BookOpen, 
  Award, 
  ArrowRight, 
  Printer, 
  X,
  Database,
  FolderTree,
  ChevronRight,
  ChevronDown,
  Filter,
  Sliders,
  CheckSquare,
  Square,
  PlusCircle,
  Upload,
  Sparkles,
  HelpCircle,
  FileText,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileUp
} from 'lucide-react';

interface ClipboardRubricMeta {
  clipboardId: number; // 1 = Mentals, 2 = Generals, 3 = Particulars, 4 = Causation
  weight: number; // 1, 2, 3
  isEliminative: boolean; // Underline: must be covered
}

interface ScoredRemedy {
  abbrev: string;
  name: string;
  remedyId?: number;
  totalPoints: number;
  symptomsCovered: number;
  grades: Record<string | number, number>;
  eliminated: boolean;
}

export const RadarRepertoryDesk: React.FC = () => {
  const { currentVisit, selectedPatient, addPrescription } = useClinic();

  // Database stats & chapters
  const [dbStats, setDbStats] = useState({
    rubrics: 146201,
    remedies: 2432,
    chapters: 103,
    links: 1379592,
    materiaMedica: 686,
  });
  const [chapters, setChapters] = useState<ChapterItem[]>([]);
  const [selectedChapter, setSelectedChapter] = useState('Mind');

  // Left Explorer Mode: 'TREE' vs 'SEARCH'
  const [explorerMode, setExplorerMode] = useState<'TREE' | 'SEARCH'>('TREE');

  // Tree Mode State
  const [treeTopics, setTreeTopics] = useState<TreeTopic[]>([]);
  const [expandedTopic, setExpandedTopic] = useState<string | null>('anxiety');
  const [treeSubrubrics, setTreeSubrubrics] = useState<RubricSearchResult[]>([]);
  const [loadingTree, setLoadingTree] = useState(false);

  // Search Mode State
  const [searchQuery, setSearchQuery] = useState('');
  const [availableRubrics, setAvailableRubrics] = useState<RubricSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [, startTransition] = useTransition();

  // Active Clipboard Tab in Grid: 0 = All Combined Totality, 1 = Mentals, 2 = Generals, 3 = Particulars, 4 = Causation
  const [activeClipboardTab, setActiveClipboardTab] = useState<number>(0);

  // Selected Rubrics and their metadata (Clipboard ID, Weight, Eliminative)
  const [selectedRubricMeta, setSelectedRubricMeta] = useState<Record<string | number, ClipboardRubricMeta>>(() => {
    try {
      const saved = localStorage.getItem('homoeo_selected_rubrics');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Object.keys(parsed).length > 0) return parsed;
      }
    } catch (e) {}
    return {
      46109: { clipboardId: 1, weight: 2, isEliminative: false }, // Mind, anxiety
      47908: { clipboardId: 1, weight: 1, isEliminative: false }, // Mind, fear
      200: { clipboardId: 3, weight: 2, isEliminative: true }, // Abdomen, distension, evening (Eliminative)
      61: { clipboardId: 2, weight: 1, isEliminative: false }, // Abdomen, coldness
    };
  });

  // Sync to localStorage and listen for updates from AI Voice Intake
  useEffect(() => {
    try {
      localStorage.setItem('homoeo_selected_rubrics', JSON.stringify(selectedRubricMeta));
    } catch (e) {}
  }, [selectedRubricMeta]);

  useEffect(() => {
    const handleStorageUpdate = () => {
      try {
        const saved = localStorage.getItem('homoeo_selected_rubrics');
        if (saved) {
          setSelectedRubricMeta(JSON.parse(saved));
        }
      } catch (e) {}
    };

    window.addEventListener('homoeo_rubrics_updated', handleStorageUpdate);
    window.addEventListener('storage', handleStorageUpdate);
    return () => {
      window.removeEventListener('homoeo_rubrics_updated', handleStorageUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
    };
  }, []);

  // Full detailed rubrics data with remedies
  const [activeRubrics, setActiveRubrics] = useState<RubricFullDetail[]>([]);
  const [inspectRemedy, setInspectRemedy] = useState<MateriaMedicaMonograph | null>(null);
  const [loadingMonograph, setLoadingMonograph] = useState(false);
  const [appliedRemedyToast, setAppliedRemedyToast] = useState<string | null>(null);

  // Modals for Adding Rubric, Importing RadarOpus data, and Parity info
  const [showAddRubricModal, setShowAddRubricModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showRadarOpusInfoModal, setShowRadarOpusInfoModal] = useState(false);

  // Add Rubric Form state
  const [newChapter, setNewChapter] = useState('Mind');
  const [customChapterName, setCustomChapterName] = useState('');
  const [newRubricName, setNewRubricName] = useState('');
  const [newSource, setNewSource] = useState('RadarOpus Proving Addition');
  const [newRemedies, setNewRemedies] = useState<Array<{ abbrev: string; name: string; grade: number }>>([]);
  const [remedyQuery, setRemedyQuery] = useState('');
  const [remedySuggestions, setRemedySuggestions] = useState<RemedySuggestion[]>([]);
  const [selectedRemedyGrade, setSelectedRemedyGrade] = useState<number>(3);
  const [autoAddToClipboard, setAutoAddToClipboard] = useState(true);
  const [targetClipboardId, setTargetClipboardId] = useState(1);
  const [isSavingRubric, setIsSavingRubric] = useState(false);
  const [rubricError, setRubricError] = useState<string | null>(null);
  const [rubricSuccess, setRubricSuccess] = useState<string | null>(null);

  // Import Modal state
  const [importActiveTab, setImportActiveTab] = useState<'guide' | 'paste' | 'file'>('paste');
  const [importText, setImportText] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ success: boolean; addedCount: number; message: string } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Debounced search for remedies when typing in Add Rubric
  useEffect(() => {
    if (!remedyQuery.trim() || remedyQuery.trim().length < 2) {
      setRemedySuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      searchRemedies(remedyQuery).then(res => setRemedySuggestions(res));
    }, 200);
    return () => clearTimeout(timer);
  }, [remedyQuery]);

  // Initial Load: stats & chapters
  useEffect(() => {
    fetchDatabaseStats().then(stats => setDbStats(stats));
    fetchAllChapters().then(chs => setChapters(chs));
  }, []);

  // Tree Mode: Load topics when chapter changes
  useEffect(() => {
    if (explorerMode === 'TREE') {
      setLoadingTree(true);
      fetchChapterTreeTopics(selectedChapter).then(topics => {
        setTreeTopics(topics);
        setLoadingTree(false);
        if (topics.length > 0) {
          const firstTopic = topics[0].topic;
          setExpandedTopic(firstTopic);
          fetchTreeSubrubrics(selectedChapter, firstTopic).then(subs => {
            setTreeSubrubrics(subs);
          });
        } else {
          setExpandedTopic(null);
          setTreeSubrubrics([]);
        }
      });
    }
  }, [selectedChapter, explorerMode]);

  // Tree Mode: Expand topic to view sub-rubrics
  const handleSelectTopic = (topic: string) => {
    if (expandedTopic === topic) {
      setExpandedTopic(null);
      setTreeSubrubrics([]);
    } else {
      setExpandedTopic(topic);
      setLoadingTree(true);
      fetchTreeSubrubrics(selectedChapter, topic).then(subs => {
        setTreeSubrubrics(subs);
        setLoadingTree(false);
      });
    }
  };

  // Search Mode Effect
  useEffect(() => {
    if (explorerMode === 'SEARCH') {
      let cancelled = false;
      setIsSearching(true);

      const timer = setTimeout(() => {
        searchDatabaseRubrics(searchQuery, selectedChapter, 40).then(results => {
          if (!cancelled) {
            startTransition(() => {
              setAvailableRubrics(results);
              setIsSearching(false);
            });
          }
        });
      }, 150);

      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
  }, [searchQuery, selectedChapter, explorerMode]);

  // Fetch details for selected rubrics whenever the keys change
  const selectedRubricIds = Object.keys(selectedRubricMeta);
  useEffect(() => {
    fetchRubricsDetails(selectedRubricIds).then(details => {
      setActiveRubrics(details);
    });
  }, [selectedRubricIds.join(',')]);

  // Add rubric with target clipboard (1=Mentals, 2=Generals, 3=Particulars, 4=Causation)
  const handleAddRubricToClipboard = (id: number | string, clipboardId: number = 1) => {
    setSelectedRubricMeta(prev => ({
      ...prev,
      [id]: {
        clipboardId: clipboardId,
        weight: 1,
        isEliminative: false,
      }
    }));
  };

  const handleRemoveRubric = (id: number | string) => {
    setSelectedRubricMeta(prev => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const handleToggleEliminative = (id: number | string) => {
    setSelectedRubricMeta(prev => {
      const current = prev[id] || { clipboardId: 1, weight: 1, isEliminative: false };
      return {
        ...prev,
        [id]: { ...current, isEliminative: !current.isEliminative }
      };
    });
  };

  const handleChangeWeight = (id: number | string, weight: number) => {
    setSelectedRubricMeta(prev => {
      const current = prev[id] || { clipboardId: 1, weight: 1, isEliminative: false };
      return {
        ...prev,
        [id]: { ...current, weight }
      };
    });
  };

  const handleChangeClipboard = (id: number | string, clipboardId: number) => {
    setSelectedRubricMeta(prev => {
      const current = prev[id] || { clipboardId: 1, weight: 1, isEliminative: false };
      return {
        ...prev,
        [id]: { ...current, clipboardId }
      };
    });
  };

  // Filter rubrics based on active clipboard tab
  const displayRubrics = activeClipboardTab === 0
    ? activeRubrics
    : activeRubrics.filter(r => selectedRubricMeta[r.id]?.clipboardId === activeClipboardTab);

  // Compute live scores for all remedies
  const remedyScoresMap: Record<string, ScoredRemedy> = {};

  displayRubrics.forEach(rubric => {
    const meta = selectedRubricMeta[rubric.id] || { clipboardId: 1, weight: 1, isEliminative: false };
    const rubricWeight = meta.weight || 1;

    Object.entries(rubric.remedies || {}).forEach(([abbr, info]) => {
      if (!remedyScoresMap[abbr]) {
        remedyScoresMap[abbr] = {
          abbrev: abbr,
          name: info.remedyName || abbr,
          remedyId: info.remedyId,
          totalPoints: 0,
          symptomsCovered: 0,
          grades: {},
          eliminated: false,
        };
      }
      const points = info.grade * rubricWeight;
      remedyScoresMap[abbr].totalPoints += points;
      remedyScoresMap[abbr].symptomsCovered += 1;
      remedyScoresMap[abbr].grades[rubric.id] = info.grade;
    });
  });

  // Check Eliminative Rubrics: if any active rubric is marked eliminative, eliminate remedies that don't cover it
  const eliminativeRubricIds = displayRubrics
    .filter(r => selectedRubricMeta[r.id]?.isEliminative)
    .map(r => r.id);

  Object.values(remedyScoresMap).forEach(remedy => {
    for (const elimId of eliminativeRubricIds) {
      if (!remedy.grades[elimId] || remedy.grades[elimId] <= 0) {
        remedy.eliminated = true;
        break;
      }
    }
  });

  // Sort remedies: non-eliminated first, then by symptoms covered descending, then total points descending
  const sortedRemedies = Object.values(remedyScoresMap).sort((a, b) => {
    if (a.eliminated !== b.eliminated) {
      return a.eliminated ? 1 : -1;
    }
    if (b.symptomsCovered !== a.symptomsCovered) {
      return b.symptomsCovered - a.symptomsCovered;
    }
    return b.totalPoints - a.totalPoints;
  });

  // Helper to parse pasted or uploaded text for bulk import
  const parseRubricsImport = (text: string): NewRubricPayload[] => {
    const trimmed = text.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((item: any) => ({
            chapter: item.chapter || 'Mind',
            rubricName: item.rubricName || item.rubric || '',
            source: item.source || 'RadarOpus Import',
            remedies: Array.isArray(item.remedies) ? item.remedies : [],
          })).filter(r => r.rubricName);
        }
      } catch {}
    }

    const lines = trimmed.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
    const results: NewRubricPayload[] = [];

    for (const line of lines) {
      let parts: string[] = [];
      if (line.includes('|')) {
        parts = line.split('|').map(p => p.trim());
      } else if (line.includes('\t')) {
        parts = line.split('\t').map(p => p.trim());
      } else {
        parts = line.split(',').map(p => p.trim());
      }

      if (parts.length >= 2) {
        const chapter = parts[0] || 'Mind';
        const rubricName = parts[1] || '';
        let source = 'RadarOpus Research Addition';
        let remStr = '';

        if (parts.length >= 4) {
          source = parts[2] || source;
          remStr = parts.slice(3).join(', ');
        } else if (parts.length === 3) {
          if (parts[2].includes(':') || parts[2].includes(';') || parts[2].includes(' ')) {
            remStr = parts[2];
          } else {
            source = parts[2];
          }
        }

        const remedies: Array<{ abbrev: string; grade: number }> = [];
        if (remStr) {
          const tokens = remStr.split(/[,;\s]+/).filter(Boolean);
          for (const tok of tokens) {
            if (tok.includes(':')) {
              const [ab, gr] = tok.split(':');
              if (ab) remedies.push({ abbrev: ab.trim().toLowerCase(), grade: parseInt(gr, 10) || 1 });
            } else {
              remedies.push({ abbrev: tok.trim().toLowerCase(), grade: 1 });
            }
          }
        }

        if (rubricName) {
          results.push({
            chapter,
            rubricName,
            source,
            remedies,
          });
        }
      }
    }
    return results;
  };

  const handleAddRemedyToNewRubric = (abbrev: string, name?: string, grade: number = 3) => {
    if (!abbrev.trim()) return;
    const cleanAbbr = abbrev.trim().toLowerCase();
    const existing = newRemedies.find(r => r.abbrev.toLowerCase() === cleanAbbr);
    if (existing) {
      setNewRemedies(prev => prev.map(r => r.abbrev.toLowerCase() === cleanAbbr ? { ...r, grade } : r));
    } else {
      setNewRemedies(prev => [...prev, { abbrev: cleanAbbr, name: name || cleanAbbr, grade }]);
    }
    setRemedyQuery('');
    setRemedySuggestions([]);
  };

  const handleRemoveRemedyFromNewRubric = (abbrev: string) => {
    setNewRemedies(prev => prev.filter(r => r.abbrev !== abbrev));
  };

  const handleSaveNewRubric = async () => {
    setRubricError(null);
    setRubricSuccess(null);
    const effChapter = newChapter === '__CUSTOM__' ? customChapterName.trim() : newChapter.trim();
    if (!effChapter) {
      setRubricError('Please select or specify a repertory chapter.');
      return;
    }
    if (!newRubricName.trim()) {
      setRubricError('Please enter a rubric name (e.g. "Anxiety, anticipatory, public speaking").');
      return;
    }

    setIsSavingRubric(true);
    try {
      const res = await addCustomRubric({
        chapter: effChapter,
        rubricName: newRubricName.trim(),
        source: newSource.trim() || 'Modern Clinical Research',
        remedies: newRemedies,
      });

      setRubricSuccess(res.message);
      fetchDatabaseStats().then(setDbStats);
      fetchAllChapters().then(setChapters);

      if (autoAddToClipboard && res.rubric) {
        const newRubId = res.rubric.id;
        setSelectedRubricMeta(prev => ({
          ...prev,
          [newRubId]: {
            clipboardId: targetClipboardId,
            weight: 2,
            isEliminative: false,
          }
        }));
      }

      setNewRubricName('');
      setNewRemedies([]);
      setCustomChapterName('');

      setTimeout(() => {
        setShowAddRubricModal(false);
        setRubricSuccess(null);
      }, 1500);
    } catch (err: any) {
      setRubricError(err.message || 'Failed to save rubric');
    } finally {
      setIsSavingRubric(false);
    }
  };

  const handleExecuteBulkImport = async () => {
    setImportError(null);
    setImportResult(null);
    const parsed = parseRubricsImport(importText);
    if (parsed.length === 0) {
      setImportError('No valid rubrics could be parsed from the provided text. Please check the format in the guide tab.');
      return;
    }

    setIsImporting(true);
    try {
      const res = await bulkImportRubrics(parsed);
      setImportResult(res);
      fetchDatabaseStats().then(setDbStats);
      fetchAllChapters().then(setChapters);
      setImportText('');
    } catch (err: any) {
      setImportError(err.message || 'Import failed');
    } finally {
      setIsImporting(false);
    }
  };

  const handleOpenMonograph = async (remedy: ScoredRemedy) => {
    setLoadingMonograph(true);
    setInspectRemedy(null);
    try {
      const data = await fetchRemedyMateriaMedica(remedy.remedyId || remedy.abbrev);
      if (data) {
        setInspectRemedy(data);
      } else {
        setInspectRemedy({
          abbrev: remedy.abbrev,
          name: remedy.name,
          heading: remedy.name.toUpperCase(),
          sections: [
            { heading: 'General Clinical Indications', content: `Classical remedy ${remedy.name} (${remedy.abbrev}) indicated across ${remedy.symptomsCovered} patient symptoms.` }
          ]
        });
      }
    } finally {
      setLoadingMonograph(false);
    }
  };

  const handlePrescribeRemedy = (remedy: ScoredRemedy | MateriaMedicaMonograph) => {
    addPrescription({
      medicineName: remedy.name,
      potency: '200C',
      prescription: '4 globules in morning on empty stomach',
      tips: `Indicated by classical repertory scoring (${displayRubrics.length} rubrics)`,
      days: 14,
      yesGenericName: remedy.abbrev,
    });
    setAppliedRemedyToast(`Added ${remedy.name} 200C to Patient Prescription!`);
    setTimeout(() => setAppliedRemedyToast(null), 3000);
  };

  return (
    <div className="p-3.5 sm:p-6 max-w-[1750px] mx-auto space-y-4 sm:space-y-6">
      {/* Toast Notification */}
      {appliedRemedyToast && (
        <div className="bg-teal-800 text-white px-4 py-2.5 rounded-lg shadow-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-teal-200" />
            <span className="font-semibold text-xs">{appliedRemedyToast}</span>
          </div>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 flex flex-wrap items-center justify-between gap-4 transition-colors">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-teal-800 flex items-center justify-center text-white font-bold shadow-xs">
            <Layers className="w-5 h-5 text-teal-100" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                Synthesis Repertory & Multi-Clipboard Matrix
              </h2>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                Classical Repertory Engine
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Comparative Analysis for:{' '}
              <strong className="text-slate-800 dark:text-slate-200 font-semibold">
                {selectedPatient ? `${selectedPatient.title} ${selectedPatient.firstName} ${selectedPatient.surname}` : 'Patient'}
              </strong>{' '}
              <span className="text-slate-400 dark:text-slate-500 font-mono text-[11px]">(PRN: {currentVisit?.prn || selectedPatient?.prn || '---'})</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Database stats pill - clickable for RadarOpus 250k+ vs 178k Parity Guide */}
          <button
            type="button"
            onClick={() => setShowRadarOpusInfoModal(true)}
            title="Click to view: RadarOpus (250k+) vs Classical (178k) Database Architecture"
            className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-750 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors cursor-pointer group"
          >
            <Database className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 group-hover:scale-110 transition-transform" />
            <span>
              {dbStats.rubrics.toLocaleString()} Rubrics • {dbStats.remedies.toLocaleString()} Remedies
            </span>
            <span className="text-[10px] bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 px-1.5 py-0.2 rounded font-semibold">
              178k+ Core
            </span>
            <HelpCircle className="w-3.5 h-3.5 text-slate-400 group-hover:text-teal-600 transition-colors" />
          </button>

          {/* + Add Research Rubric (Daily Proving & Clinical Additions) */}
          <button
            type="button"
            onClick={() => {
              setNewChapter(selectedChapter || 'Mind');
              setShowAddRubricModal(true);
            }}
            className="px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>+ Add Research Rubric</span>
          </button>

          {/* Bulk Import from RadarOpus USB Pendrive / CSV */}
          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            <span>Import RadarOpus / CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>Print Analysis</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Left = Tree / Search Explorer, Right = Radar Multi-Clipboard Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        {/* Left 4 Cols: Book Tree / Search Explorer */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-3 flex flex-col h-[520px] sm:h-[620px] lg:h-[820px] transition-colors">
          {/* Explorer Header & Mode Toggle */}
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-slate-100">
                Repertory Explorer
              </span>
            </div>

            {/* Tree vs Search Toggle Button */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
              <button
                onClick={() => setExplorerMode('TREE')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-all ${
                  explorerMode === 'TREE'
                    ? 'bg-teal-800 dark:bg-teal-700 text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <FolderTree className="w-3.5 h-3.5" />
                <span>Tree Book</span>
              </button>
              <button
                onClick={() => setExplorerMode('SEARCH')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-all ${
                  explorerMode === 'SEARCH'
                    ? 'bg-teal-800 dark:bg-teal-700 text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Fast Search</span>
              </button>
            </div>
          </div>

          {/* Chapter Selector Dropdown */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
            {chapters.slice(0, 14).map(ch => (
              <button
                key={ch.name}
                onClick={() => setSelectedChapter(ch.name)}
                className={`text-[11px] px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  selectedChapter === ch.name
                    ? 'bg-teal-800 dark:bg-teal-700 text-white font-semibold shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {ch.name} ({ch.rubric_count})
              </button>
            ))}
          </div>

          {/* MODE A: HIERARCHICAL TREE BOOK VIEW */}
          {explorerMode === 'TREE' && (
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium px-1 flex items-center justify-between">
                <span>Chapter: <strong className="text-teal-900 dark:text-teal-300 font-semibold">{selectedChapter}</strong></span>
                <span>{treeTopics.length} Topics</span>
              </div>

              {loadingTree && treeTopics.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">
                  Loading {selectedChapter} hierarchy...
                </div>
              )}

              {treeTopics.map(item => {
                const isExpanded = expandedTopic === item.topic;
                return (
                  <div key={item.topic} className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-slate-50/50 dark:bg-slate-800/40">
                    {/* Topic Header Node */}
                    <div
                      onClick={() => handleSelectTopic(item.topic)}
                      className={`p-2.5 flex items-center justify-between cursor-pointer transition-colors ${
                        isExpanded ? 'bg-teal-50/70 dark:bg-teal-950/40 border-b border-teal-200 dark:border-teal-800/60' : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-teal-800 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-slate-900 uppercase truncate">
                          {item.topic}
                        </span>
                      </div>
                      <span className="text-[10px] bg-slate-200/80 text-slate-700 px-2 py-0.5 rounded font-mono font-medium">
                        {item.sub_count}
                      </span>
                    </div>

                    {/* Sub-Rubrics Branch */}
                    {isExpanded && (
                      <div className="p-2 space-y-1 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                        {treeSubrubrics.length === 0 && (
                          <div className="p-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
                            Loading sub-rubrics...
                          </div>
                        )}
                        {treeSubrubrics.map(sub => {
                          const isAdded = !!selectedRubricMeta[sub.id];
                          return (
                            <div key={sub.id} className="pt-1.5 flex items-center justify-between gap-2">
                              <div className="flex-1 min-w-0">
                                <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate" title={sub.full_path}>
                                  {sub.rubric_name}
                                </div>
                                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                                  {sub.remedy_count} remedies
                                </span>
                              </div>

                              {!isAdded ? (
                                <div className="flex items-center gap-1 shrink-0 font-mono">
                                  <button
                                    onClick={() => handleAddRubricToClipboard(sub.id, 1)}
                                    className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-700 dark:text-slate-300 hover:text-teal-800 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-medium cursor-pointer transition-colors"
                                    title="Add to Clipboard 1 (Mentals)"
                                  >
                                    +CB1
                                  </button>
                                  <button
                                    onClick={() => handleAddRubricToClipboard(sub.id, 2)}
                                    className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-700 dark:text-slate-300 hover:text-teal-800 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-medium cursor-pointer transition-colors"
                                    title="Add to Clipboard 2 (Generals)"
                                  >
                                    +CB2
                                  </button>
                                  <button
                                    onClick={() => handleAddRubricToClipboard(sub.id, 3)}
                                    className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-700 dark:text-slate-300 hover:text-teal-800 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-medium cursor-pointer transition-colors"
                                    title="Add to Clipboard 3 (Particulars)"
                                  >
                                    +CB3
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[10px] text-teal-800 dark:text-teal-300 font-mono font-medium px-2 py-0.5 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 rounded shrink-0">
                                  In CB{selectedRubricMeta[sub.id]?.clipboardId || 1}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* MODE B: FAST SEARCH VIEW */}
          {explorerMode === 'SEARCH' && (
            <div className="flex-1 flex flex-col space-y-3 overflow-hidden">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  type="text"
                  placeholder="Search rubrics (e.g. distension evening, anxiety, fear)..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-700/20 dark:focus:ring-teal-500/20 focus:border-teal-700 dark:focus:border-teal-500 font-medium placeholder-slate-400 dark:placeholder-slate-500"
                />
                {isSearching && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-medium text-teal-700 dark:text-teal-400">
                    searching...
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                {availableRubrics.length === 0 && !isSearching && (
                  <div className="p-6 text-center text-xs text-slate-400 dark:text-slate-500">
                    No rubrics found. Try typing another symptom keyword.
                  </div>
                )}

                {availableRubrics.map(rubric => {
                  const isAdded = !!selectedRubricMeta[rubric.id];
                  return (
                    <div
                      key={rubric.id}
                      className={`p-2.5 rounded-lg border transition-all flex items-center justify-between gap-2 ${
                        isAdded 
                          ? 'bg-teal-50/60 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800/60' 
                          : 'bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <span className="text-[9px] font-semibold text-teal-800 dark:text-teal-400 uppercase block font-mono">
                          {rubric.chapter}
                        </span>
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate" title={rubric.full_path}>
                          {rubric.rubric_name}
                        </div>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                          {rubric.remedy_count} remedies
                        </span>
                      </div>

                      {!isAdded ? (
                        <div className="flex items-center gap-1 shrink-0 font-mono">
                          <button
                            onClick={() => handleAddRubricToClipboard(rubric.id, 1)}
                            className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-700 dark:text-slate-300 hover:text-teal-800 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-medium cursor-pointer transition-colors"
                            title="Add to Clipboard 1 (Mentals)"
                          >
                            +CB1
                          </button>
                          <button
                            onClick={() => handleAddRubricToClipboard(rubric.id, 2)}
                            className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-700 dark:text-slate-300 hover:text-teal-800 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-medium cursor-pointer transition-colors"
                            title="Add to Clipboard 2 (Generals)"
                          >
                            +CB2
                          </button>
                          <button
                            onClick={() => handleAddRubricToClipboard(rubric.id, 3)}
                            className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-700 dark:text-slate-300 hover:text-teal-800 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-medium cursor-pointer transition-colors"
                            title="Add to Clipboard 3 (Particulars)"
                          >
                            +CB3
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-teal-800 dark:text-teal-300 font-mono font-medium px-2 py-0.5 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 rounded shrink-0">
                          In CB{selectedRubricMeta[rubric.id]?.clipboardId || 1}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right 8 Cols: The Radar Multi-Clipboard Matrix Table */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-4 flex flex-col h-[560px] sm:h-[660px] lg:h-[820px] transition-colors">
          {/* Radar Multi-Clipboard Tabs */}
          <div className="flex flex-wrap items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Tab 0: Master Combined Totality */}
              <button
                onClick={() => setActiveClipboardTab(0)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeClipboardTab === 0
                    ? 'bg-teal-800 dark:bg-teal-700 text-white shadow-xs font-semibold'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span>Master Totality</span>
                <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                  activeClipboardTab === 0 ? 'bg-teal-950 dark:bg-teal-900 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}>
                  {activeRubrics.length}
                </span>
              </button>

              {/* Clipboards 1 to 4 */}
              {RADAR_CLIPBOARDS.map(cb => {
                const count = activeRubrics.filter(r => selectedRubricMeta[r.id]?.clipboardId === cb.id).length;
                const isActive = activeClipboardTab === cb.id;
                return (
                  <button
                    key={cb.id}
                    onClick={() => setActiveClipboardTab(cb.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-all ${
                      isActive
                        ? 'bg-teal-800 dark:bg-teal-700 text-white shadow-xs font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span>CB{cb.id}: {cb.name}</span>
                    <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                      isActive ? 'bg-teal-950 dark:bg-teal-900 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              {eliminativeRubricIds.length > 0 && (
                <span className="text-xs font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-400 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/60">
                  {eliminativeRubricIds.length} Eliminative Filter Active
                </span>
              )}
              {sortedRemedies.length > 0 && (
                <span className="text-xs font-mono font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                  {sortedRemedies.filter(r => !r.eliminated).length} Valid Remedies
                </span>
              )}
            </div>
          </div>

          {/* Active Rubrics Chips (with Weight and Eliminative Toggles) */}
          <div className="bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-2 min-h-[48px] transition-colors">
            <span className="text-[10px] font-semibold uppercase text-slate-400 dark:text-slate-500 mr-1">
              Active Rubrics:
            </span>
            {displayRubrics.length === 0 ? (
              <span className="text-xs text-slate-400 dark:text-slate-500 italic">
                No rubrics in this clipboard tab. Add rubrics from the left explorer.
              </span>
            ) : (
              displayRubrics.map((r, idx) => {
                const meta = selectedRubricMeta[r.id] || { clipboardId: 1, weight: 1, isEliminative: false };
                return (
                  <div
                    key={r.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border ${
                      meta.isEliminative
                        ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800/80 text-rose-950 dark:text-rose-300 underline decoration-rose-600 decoration-2'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 shadow-2xs'
                    }`}
                  >
                    <span className="text-teal-800 dark:text-teal-400 font-mono font-bold">{idx + 1}.</span>
                    <span className="truncate max-w-[160px]" title={r.full_path}>
                      {r.chapter}: {r.rubric_name}
                    </span>

                    {/* Weight Selector */}
                    <button
                      onClick={() => handleChangeWeight(r.id, meta.weight === 3 ? 1 : meta.weight + 1)}
                      className="px-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-mono font-semibold rounded text-teal-800 dark:text-teal-300 cursor-pointer"
                      title="Toggle Rubric Weight (1x, 2x, 3x)"
                    >
                      {meta.weight}x
                    </button>

                    {/* Eliminative Toggle */}
                    <button
                      onClick={() => handleToggleEliminative(r.id)}
                      className={`p-0.5 rounded cursor-pointer ${
                        meta.isEliminative ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300'
                      }`}
                      title={meta.isEliminative ? 'Eliminative: remedies without this are excluded' : 'Click to make Eliminative (Underline)'}
                    >
                      {meta.isEliminative ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                    </button>

                    {/* Remove Rubric */}
                    <button
                      onClick={() => handleRemoveRubric(r.id)}
                      className="text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 ml-0.5 cursor-pointer"
                      title="Remove rubric"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Scoring Grid Table */}
          <div className="flex-1 overflow-x-auto overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 transition-colors">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-900 dark:bg-slate-950 text-white sticky top-0 z-10 text-[11px] font-semibold">
                <tr>
                  <th className="p-2.5 border-r border-slate-800 w-10 text-center font-mono">#</th>
                  <th className="p-2.5 border-r border-slate-800 min-w-[140px]">Remedy</th>
                  <th className="p-2.5 border-r border-slate-800 text-center bg-slate-800 dark:bg-slate-900 text-slate-200 w-24 font-mono">
                    Symptoms ({displayRubrics.length})
                  </th>
                  <th className="p-2.5 border-r border-slate-800 text-center bg-slate-800 dark:bg-slate-900 text-slate-200 w-20 font-mono">
                    Points
                  </th>
                  {/* Dynamic Columns for Selected Rubrics */}
                  {displayRubrics.map((rubric, idx) => {
                    const meta = selectedRubricMeta[rubric.id];
                    return (
                      <th
                        key={rubric.id}
                        className={`p-2 border-r border-slate-800 text-center max-w-[110px] truncate ${
                          meta?.isEliminative ? 'bg-rose-950/80 text-rose-200' : ''
                        }`}
                        title={`${rubric.chapter}: ${rubric.rubric_name}`}
                      >
                        <span className="block text-[9px] text-slate-400 font-mono">
                          R{idx + 1} {meta?.weight > 1 ? `(${meta.weight}x)` : ''}
                        </span>
                        <span className="text-[10px] text-slate-200 truncate block">
                          {rubric.rubric_name.substring(0, 14)}...
                        </span>
                      </th>
                    );
                  })}
                  <th className="p-2.5 text-center min-w-[130px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-800 dark:text-slate-200">
                {sortedRemedies.slice(0, 60).map((scored, index) => {
                  const isTopMatch = index === 0 && !scored.eliminated;
                  return (
                    <tr
                      key={scored.abbrev}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                        scored.eliminated ? 'opacity-30 bg-slate-50 dark:bg-slate-950 line-through' : (isTopMatch ? 'bg-teal-50/40 dark:bg-teal-950/30 font-medium' : '')
                      }`}
                    >
                      {/* Rank */}
                      <td className="p-2.5 border-r border-slate-200 dark:border-slate-800 text-center font-mono">
                        {isTopMatch ? (
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-teal-800 dark:bg-teal-700 text-white text-[10px] font-bold">
                            1
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500 text-xs">{index + 1}</span>
                        )}
                      </td>

                      {/* Remedy Name & Abbr */}
                      <td className="p-2.5 border-r border-slate-200 dark:border-slate-800">
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-slate-100 block text-xs">
                              {scored.name}
                            </span>
                            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                              {scored.abbrev}
                            </span>
                          </div>
                          {isTopMatch && (
                            <span className="text-[9px] bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-400 border border-teal-200 dark:border-teal-800/60 font-medium px-1.5 py-0.5 rounded">
                              Simillimum
                            </span>
                          )}
                          {scored.eliminated && (
                            <span className="text-[9px] bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 font-medium px-1.5 py-0.5 rounded">
                              Eliminated
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Symptoms Covered */}
                      <td className="p-2.5 border-r border-slate-200 dark:border-slate-800 text-center font-mono font-semibold text-teal-900 dark:text-teal-300">
                        {scored.symptomsCovered}/{displayRubrics.length}
                      </td>

                      {/* Total Points */}
                      <td className="p-2.5 border-r border-slate-200 dark:border-slate-800 text-center font-mono font-bold text-slate-900 dark:text-slate-100 text-sm">
                        {scored.totalPoints}
                      </td>

                      {/* Grade in Each Rubric */}
                      {displayRubrics.map(rubric => {
                        const grade = scored.grades[rubric.id] || 0;
                        return (
                          <td
                            key={rubric.id}
                            className="p-2 border-r border-slate-200 dark:border-slate-800 text-center"
                          >
                            {grade === 4 && (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-teal-900 dark:bg-teal-700 text-white font-bold text-xs">
                                4
                              </span>
                            )}
                            {grade === 3 && (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-teal-700 dark:bg-teal-600 text-white font-bold text-xs">
                                3
                              </span>
                            )}
                            {grade === 2 && (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold text-xs border border-transparent dark:border-slate-700">
                                2
                              </span>
                            )}
                            {grade === 1 && (
                              <span className="inline-block px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-400 font-normal text-xs">
                                1
                              </span>
                            )}
                            {grade === 0 && (
                              <span className="text-slate-300 dark:text-slate-600 text-[10px]">-</span>
                            )}
                          </td>
                        );
                      })}

                      {/* Actions: View Monograph & Prescribe */}
                      <td className="p-2 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => handleOpenMonograph(scored)}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-transparent dark:border-slate-700 rounded text-[11px] font-medium cursor-pointer transition-colors"
                            title="Open Boericke Materia Medica"
                          >
                            Monograph
                          </button>
                          <button
                            onClick={() => handlePrescribeRemedy(scored)}
                            disabled={scored.eliminated}
                            className="px-2.5 py-1 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 disabled:bg-slate-200 dark:disabled:bg-slate-800 text-white rounded text-[11px] font-medium cursor-pointer transition-colors"
                            title="Add to Patient Prescription"
                          >
                            Rx
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Top Recommendation Highlight Card */}
          {sortedRemedies.length > 0 && !sortedRemedies[0].eliminated && (
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 shrink-0 transition-colors">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-md bg-teal-800 dark:bg-teal-700 text-white flex items-center justify-center">
                  <Award className="w-4 h-4 text-teal-100" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Highest Ranking Remedy: <strong className="text-teal-900 dark:text-teal-300 font-bold">{sortedRemedies[0].name}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Covers <strong className="text-slate-700 dark:text-slate-300 font-semibold">{sortedRemedies[0].symptomsCovered}/{displayRubrics.length}</strong> rubrics with <strong className="text-slate-700 dark:text-slate-300 font-semibold">{sortedRemedies[0].totalPoints}</strong> points.
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleOpenMonograph(sortedRemedies[0])}
                  className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-medium cursor-pointer transition-colors"
                >
                  Boericke Monograph
                </button>
                <button
                  onClick={() => handlePrescribeRemedy(sortedRemedies[0])}
                  className="px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-1.5 transition-colors"
                >
                  <span>Prescribe</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Boericke Materia Medica Monograph Slide-Over Drawer */}
      {inspectRemedy && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 w-full max-w-xl h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-200 border-l border-slate-200 dark:border-slate-800">
            {/* Drawer Header */}
            <div className="bg-slate-900 dark:bg-slate-950 text-white p-5 flex items-center justify-between border-b border-slate-800">
              <div>
                <div className="text-[11px] font-semibold text-teal-300 uppercase tracking-wider flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5" />
                  Boericke Materia Medica
                </div>
                <h3 className="text-base font-bold text-white mt-0.5">{inspectRemedy.heading || inspectRemedy.name}</h3>
                <div className="text-xs text-slate-400">
                  Abbreviation: <span className="text-teal-200 font-mono font-semibold">{inspectRemedy.abbrev}</span>
                </div>
              </div>
              <button
                onClick={() => setInspectRemedy(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Monograph Body */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs bg-white dark:bg-slate-900">
              {inspectRemedy.sections && inspectRemedy.sections.length > 0 ? (
                inspectRemedy.sections.map((sec, idx) => (
                  <div key={idx} className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-lg border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <span className="font-bold uppercase text-slate-900 dark:text-slate-100 block text-[11px] border-b border-slate-200 dark:border-slate-700 pb-1">
                      {sec.heading}
                    </span>
                    <div className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {sec.content}
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-lg text-slate-600 dark:text-slate-400">
                  No additional monograph sections available for this remedy.
                </div>
              )}
            </div>

            {/* Drawer Footer */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <button
                onClick={() => setInspectRemedy(null)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg font-medium text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 cursor-pointer transition-colors text-xs"
              >
                Close
              </button>
              <button
                onClick={() => {
                  handlePrescribeRemedy(inspectRemedy);
                  setInspectRemedy(null);
                }}
                className="px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg font-semibold text-xs cursor-pointer flex items-center gap-1.5 transition-colors"
              >
                <span>Add to Prescription</span>
                <Check className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading Monograph Modal */}
      {loadingMonograph && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 p-4 rounded-lg shadow-lg flex items-center gap-3 text-xs font-semibold text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800">
            <div className="w-4 h-4 border-2 border-teal-700 dark:border-teal-400 border-t-transparent rounded-full animate-spin"></div>
            <span>Fetching Boericke Materia Medica...</span>
          </div>
        </div>
      )}

      {/* 1. Modal: Add Clinical Research Rubric */}
      {showAddRubricModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full p-6 space-y-5 my-auto max-h-[92vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-teal-800 dark:text-teal-400">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <span>Clinical Research & Rubric Studio</span>
                    <span className="text-[10px] bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 px-2 py-0.5 rounded font-mono font-semibold">
                      Synthesis Additions
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Add new modern provings, clinical additions, or custom rubrics to SQLite database
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddRubricModal(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Error & Success Alerts */}
            {rubricError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{rubricError}</span>
              </div>
            )}
            {rubricSuccess && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-xl text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{rubricSuccess}</span>
              </div>
            )}

            {/* Form Fields */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Chapter Selection */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Repertory Chapter *
                  </label>
                  <select
                    value={newChapter}
                    onChange={e => setNewChapter(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                  >
                    {chapters.map(c => (
                      <option key={c.name} value={c.name}>{c.name}</option>
                    ))}
                    <option value="__CUSTOM__">+ New Custom Chapter...</option>
                  </select>
                  {newChapter === '__CUSTOM__' && (
                    <input
                      type="text"
                      placeholder="Enter new chapter name..."
                      value={customChapterName}
                      onChange={e => setCustomChapterName(e.target.value)}
                      className="mt-2 w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-teal-600"
                    />
                  )}
                </div>

                {/* Citation / Research Source */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Research / Author Citation
                  </label>
                  <input
                    type="text"
                    value={newSource}
                    onChange={e => setNewSource(e.target.value)}
                    placeholder="e.g. RadarOpus Proving Addition, Dr. Sankaran"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              {/* Rubric Name */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Rubric Name / Sub-rubric Path *
                </label>
                <input
                  type="text"
                  value={newRubricName}
                  onChange={e => setNewRubricName(e.target.value)}
                  placeholder="e.g. Anxiety, anticipatory, before exam or public speaking"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
                  Full Path:{' '}
                  <span className="text-teal-700 dark:text-teal-400 font-semibold">
                    {newChapter === '__CUSTOM__' ? customChapterName || 'New Chapter' : newChapter}, {newRubricName || '...'}
                  </span>
                </p>
              </div>

              {/* Remedies & Classical Grades Picker */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Add Remedies to Rubric ({newRemedies.length} tagged)
                  </span>
                  <span className="text-[10px] text-slate-400 font-medium">
                    Grades 1 (plain), 2 (italic), 3 (bold), 4 (bold underline)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 relative">
                  {/* Remedy Search Box */}
                  <div className="relative flex-1 min-w-[180px]">
                    <input
                      type="text"
                      value={remedyQuery}
                      onChange={e => setRemedyQuery(e.target.value)}
                      placeholder="Search remedy (e.g. gels, lyc, arg-n)..."
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-teal-600"
                    />

                    {/* Suggestions dropdown */}
                    {remedySuggestions.length > 0 && (
                      <div className="absolute left-0 top-full mt-1 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl z-20 max-h-48 overflow-y-auto">
                        {remedySuggestions.map(rem => (
                          <button
                            key={rem.id}
                            type="button"
                            onClick={() => handleAddRemedyToNewRubric(rem.abbrev, rem.name, selectedRemedyGrade)}
                            className="w-full px-3 py-1.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer border-b border-slate-100 dark:border-slate-800/50"
                          >
                            <span className="font-bold font-mono text-teal-800 dark:text-teal-400 uppercase">{rem.abbrev}</span>
                            <span className="text-slate-600 dark:text-slate-400 truncate max-w-[140px] text-[11px]">{rem.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Grade Selector */}
                  <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-lg border border-slate-300 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 px-1 font-semibold">Grade:</span>
                    {[
                      { g: 4, label: '4 ★★★★', title: 'Grade 4 (Bold Underlined / 4 pts)' },
                      { g: 3, label: '3 ★★★', title: 'Grade 3 (Bold / 3 pts)' },
                      { g: 2, label: '2 ★★', title: 'Grade 2 (Italics / 2 pts)' },
                      { g: 1, label: '1 ★', title: 'Grade 1 (Plain / 1 pt)' },
                    ].map(item => (
                      <button
                        key={item.g}
                        type="button"
                        onClick={() => setSelectedRemedyGrade(item.g)}
                        title={item.title}
                        className={`px-2 py-0.5 text-[10px] font-bold rounded cursor-pointer transition-colors ${
                          selectedRemedyGrade === item.g
                            ? 'bg-teal-800 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  {/* Add button for manual abbrev entry */}
                  <button
                    type="button"
                    onClick={() => {
                      if (remedyQuery.trim()) {
                        handleAddRemedyToNewRubric(remedyQuery.trim(), undefined, selectedRemedyGrade);
                      }
                    }}
                    disabled={!remedyQuery.trim()}
                    className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 disabled:opacity-50 text-white rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    + Add
                  </button>
                </div>

                {/* Tagged Remedies Chips */}
                {newRemedies.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1 max-h-36 overflow-y-auto">
                    {newRemedies.map(rem => (
                      <span
                        key={rem.abbrev}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border ${
                          rem.grade === 4
                            ? 'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border-red-300 font-bold underline'
                            : rem.grade === 3
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-300 font-bold'
                            : rem.grade === 2
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-300 border-blue-300 italic'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-300 border-slate-300'
                        }`}
                      >
                        <span className="font-mono uppercase font-bold">{rem.abbrev}</span>
                        <span className="text-[10px] opacity-75">({rem.grade}★)</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveRemedyFromNewRubric(rem.abbrev)}
                          className="hover:text-red-700 ml-0.5 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">
                    Type a remedy abbreviation above and click + Add (e.g. 'gels', 'ars', 'sil', 'arg-n').
                  </p>
                )}
              </div>

              {/* Auto Add to Clipboard */}
              <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-800">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 dark:text-slate-300 font-medium">
                  <input
                    type="checkbox"
                    checked={autoAddToClipboard}
                    onChange={e => setAutoAddToClipboard(e.target.checked)}
                    className="accent-teal-700 rounded"
                  />
                  <span>Immediately add to Active Totality Clipboard</span>
                </label>

                {autoAddToClipboard && (
                  <select
                    value={targetClipboardId}
                    onChange={e => setTargetClipboardId(Number(e.target.value))}
                    className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 outline-none"
                  >
                    {RADAR_CLIPBOARDS.map(cb => (
                      <option key={cb.id} value={cb.id}>Clipboard {cb.id}: {cb.name}</option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => setShowAddRubricModal(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingRubric || !newRubricName.trim()}
                onClick={handleSaveNewRubric}
                className="px-4 py-2 bg-teal-800 hover:bg-teal-900 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-xs"
              >
                {isSavingRubric ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Indexing into FTS5...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Save to Repertory Database</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Modal: Bulk Import from RadarOpus / CSV / JSON */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-3xl w-full p-6 space-y-5 my-auto max-h-[92vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-teal-800 dark:text-teal-400">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Import RadarOpus / Research Rubrics
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Bulk ingest rubrics and provings from RadarOpus pendrive exports, CSV, or clinical spreadsheets
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tab Selector */}
            <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
              {[
                { id: 'paste' as const, label: 'Direct Copy-Paste / CSV', icon: FileText },
                { id: 'file' as const, label: 'Upload File (.csv / .json)', icon: FileUp },
                { id: 'guide' as const, label: 'RadarOpus Pendrive Guide', icon: HelpCircle },
              ].map(tab => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setImportActiveTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                      importActiveTab === tab.id
                        ? 'bg-teal-800 text-white font-semibold shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Status alerts */}
            {importError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}
            {importResult && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-xl text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{importResult.message}</span>
              </div>
            )}

            {/* Tab 1: Direct Copy-Paste */}
            {importActiveTab === 'paste' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Paste Rubrics Data (Pipe-separated, CSV, or Tab-separated)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setImportText(`Mind | Anxiety, anticipatory, before exams | RadarOpus 2026 | arg-n:4, gels:3, aeth:2, sil:2
Mind | Panic disorder, waking at night with fear of death | Dr. Sankaran Sensation Proving | acon:4, ars:3, phos:2
Generalities | Post-viral fatigue syndrome with muscular aches | Clinical Research 2026 | kali-p:3, gels:3, ph-ac:3, sarcol-ac:2
Sleep | Insomnia, racing thoughts after midnight | Proving Addition | coff:3, nux-v:3, kali-br:2`);
                    }}
                    className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    Load Sample Research Format
                  </button>
                </div>
                <textarea
                  rows={8}
                  value={importText}
                  onChange={e => setImportText(e.target.value)}
                  placeholder={`Format:\nChapter | Rubric Name | Source | remedies (abbrev:grade)\n\nExample:\nMind | Anxiety, public speaking | RadarOpus Modern Proving | gels:3, sil:2, lyc:3, arg-n:4`}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-3 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />

                {/* Live parsed preview */}
                {importText.trim() && (
                  <div className="bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                      Parsed Preview: {parseRubricsImport(importText).length} rubrics ready for import
                    </span>
                    <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] font-mono">
                      {parseRubricsImport(importText).slice(0, 5).map((p, idx) => (
                        <div key={idx} className="text-slate-600 dark:text-slate-400 truncate">
                          • <strong className="text-teal-700 dark:text-teal-400">{p.chapter}</strong>: {p.rubricName} ({p.remedies.length} remedies)
                        </div>
                      ))}
                      {parseRubricsImport(importText).length > 5 && (
                        <div className="text-slate-400 text-[10px]">
                          ...and {parseRubricsImport(importText).length - 5} more rubrics
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: File Upload */}
            {importActiveTab === 'file' && (
              <div className="space-y-4">
                <div className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 text-center space-y-3 bg-slate-50/50 dark:bg-slate-800/30">
                  <div className="w-12 h-12 mx-auto rounded-full bg-teal-50 dark:bg-teal-950 flex items-center justify-center text-teal-700 dark:text-teal-400">
                    <FileUp className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Choose a CSV, TXT, or JSON file from your computer or RadarOpus pendrive
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Supports exported additions, provings, and custom rubrics</p>
                  </div>
                  <input
                    type="file"
                    accept=".csv,.txt,.json"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) {
                        const reader = new FileReader();
                        reader.onload = ev => {
                          const content = ev.target?.result as string;
                          if (content) {
                            setImportText(content);
                            setImportActiveTab('paste');
                          }
                        };
                        reader.readAsText(file);
                      }
                    }}
                    className="text-xs text-slate-500 file:mr-4 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-teal-800 file:text-white hover:file:bg-teal-900 cursor-pointer"
                  />
                </div>
              </div>
            )}

            {/* Tab 3: RadarOpus Pendrive Guide */}
            {importActiveTab === 'guide' && (
              <div className="space-y-3 text-xs bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
                <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>How to export rubrics from your RadarOpus USB Pendrive / Software:</span>
                </h4>
                <ol className="list-decimal list-inside space-y-2 text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li>
                    <strong>Open RadarOpus</strong> with your USB pendrive / dongle connected to your computer.
                  </li>
                  <li>
                    Go to top menu: <strong>Additions</strong> &gt; <strong>Export additions...</strong> (or <strong>Repertory &gt; Export Rubrics</strong>).
                  </li>
                  <li>
                    Select <strong>CSV format</strong> or <strong>Text file (.txt)</strong>.
                  </li>
                  <li>
                    Save the file to your Desktop or a folder on your computer.
                  </li>
                  <li>
                    Switch back to Homeos, switch to the <strong>Upload File</strong> tab above, select your file, and click <strong>Import into Database</strong>!
                  </li>
                </ol>
                <div className="p-3 bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 rounded-lg text-teal-900 dark:text-teal-200 text-[11px] leading-relaxed mt-2">
                  <strong>💡 Zero Dongle Dependency:</strong> Once imported into Homeos, all those 250k+ rubrics and additions are stored permanently inside your local SQLite database (`data/homeopathy_master.db`). You will never need the physical USB pendrive or dongle plugged in to consult those rubrics in Homeos!
                </div>
              </div>
            )}

            {/* Modal Actions */}
            <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>

              {importActiveTab !== 'guide' && (
                <button
                  type="button"
                  disabled={isImporting || !importText.trim()}
                  onClick={handleExecuteBulkImport}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-xs"
                >
                  {isImporting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Importing into Database...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      <span>Import into Master Repertory</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. Modal: RadarOpus 250k+ vs Homeos 178k Parity Guide */}
      {showRadarOpusInfoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full p-6 space-y-5 my-auto max-h-[92vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-teal-800 dark:text-teal-400">
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Repertory Architecture: RadarOpus (250k+) vs Classical (178k)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Understanding the synthesis database sizing and bridging modern clinical research
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRadarOpusInfoModal(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Comparison Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-teal-50/50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-teal-900 dark:text-teal-200 uppercase tracking-wider text-[11px]">
                    Homeos Core Engine
                  </span>
                  <span className="font-mono font-bold text-teal-800 dark:text-teal-400">
                    178,815 Rubrics
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                  Built on the 5 foundational classical masters with 1,929,119 remedy links:
                </p>
                <ul className="list-disc list-inside space-y-1 text-slate-700 dark:text-slate-300 text-[11px]">
                  <li>Kent Synthesis (English): 74,667 rubrics</li>
                  <li>Kent Continental: 68,741 rubrics</li>
                  <li>Boger Boenninghausen (BBCR): 29,896 rubrics</li>
                  <li>Boericke Clinical: 2,793 rubrics</li>
                  <li>Boenninghausen Pocket Book: 2,718 rubrics</li>
                </ul>
              </div>

              <div className="p-4 rounded-xl bg-purple-50/50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-purple-900 dark:text-purple-200 uppercase tracking-wider text-[11px]">
                    RadarOpus Pendrive
                  </span>
                  <span className="font-mono font-bold text-purple-800 dark:text-purple-400">
                    250,000+ Rubrics
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                  Uses Synthesis Adonis / Treasure Edition (Dr. Frederik Schroyens) with 35+ years of additions:
                </p>
                <ul className="list-disc list-inside space-y-1 text-slate-700 dark:text-slate-300 text-[11px]">
                  <li>Modern provings (Sherr, Scholten, Sankaran)</li>
                  <li>New clinical diagnosis & psychiatric rubrics</li>
                  <li>Global journal additions (500k+ citations)</li>
                  <li>User additions from daily research</li>
                </ul>
              </div>
            </div>

            {/* How to bridge */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
              <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>How Homeos empowers you to bridge the gap:</span>
              </span>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                1. <strong>Add Research Rubrics Daily</strong>: Use the <span className="font-semibold text-teal-700 dark:text-teal-300">+ Add Research Rubric</span> button to insert modern provings, remedies, and grades. It indexes them instantly into SQLite &amp; FTS5 with zero lag.
              </p>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                2. <strong>Import from RadarOpus Pendrive</strong>: Use <span className="font-semibold text-teal-700 dark:text-teal-300">Import RadarOpus / CSV</span> to bulk-import thousands of rubrics directly from your pendrive without needing the physical USB hardware lock.
              </p>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => {
                  setShowRadarOpusInfoModal(false);
                  setShowImportModal(true);
                }}
                className="px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import RadarOpus Additions</span>
              </button>
              <button
                type="button"
                onClick={() => setShowRadarOpusInfoModal(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
