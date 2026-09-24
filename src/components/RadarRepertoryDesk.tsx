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
  Square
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
  const [selectedRubricMeta, setSelectedRubricMeta] = useState<Record<string | number, ClipboardRubricMeta>>({
    46109: { clipboardId: 1, weight: 2, isEliminative: false }, // Mind, anxiety
    47908: { clipboardId: 1, weight: 1, isEliminative: false }, // Mind, fear
    200: { clipboardId: 3, weight: 2, isEliminative: true }, // Abdomen, distension, evening (Eliminative)
    61: { clipboardId: 2, weight: 1, isEliminative: false }, // Abdomen, coldness
  });

  // Full detailed rubrics data with remedies
  const [activeRubrics, setActiveRubrics] = useState<RubricFullDetail[]>([]);
  const [inspectRemedy, setInspectRemedy] = useState<MateriaMedicaMonograph | null>(null);
  const [loadingMonograph, setLoadingMonograph] = useState(false);
  const [appliedRemedyToast, setAppliedRemedyToast] = useState<string | null>(null);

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
    <div className="p-6 max-w-[1750px] mx-auto space-y-6">
      {/* Toast Notification */}
      {appliedRemedyToast && (
        <div className="bg-emerald-600 text-white px-4 py-3 rounded-xl shadow-lg flex items-center justify-between animate-bounce">
          <div className="flex items-center gap-2">
            <Check className="w-5 h-5" />
            <span className="font-semibold text-sm">{appliedRemedyToast}</span>
          </div>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-700 via-purple-700 to-teal-700 flex items-center justify-center text-white font-bold shadow-md shadow-indigo-600/20">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">
                RADAR SYNTHESIS REPERTORY & MULTI-CLIPBOARD MATRIX
              </h2>
              <span className="text-[10px] bg-gradient-to-r from-purple-100 to-indigo-100 text-purple-950 font-bold px-2.5 py-0.5 rounded-full border border-purple-200">
                100% Classical Parity • Multi-Clipboard • Tree Book Engine
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Comparative Analysis for:{' '}
              <strong className="text-slate-800">
                {selectedPatient ? `${selectedPatient.title} ${selectedPatient.firstName} ${selectedPatient.surname}` : 'Patient'}
              </strong>{' '}
              (PRN: {currentVisit?.prn || selectedPatient?.prn || '---'})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Live Super Database Pill */}
          <div className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 border border-emerald-300 rounded-xl text-xs font-extrabold text-emerald-900 shadow-2xs">
            <Database className="w-4 h-4 text-emerald-600 animate-pulse" />
            <span>
              {dbStats.rubrics.toLocaleString()} Rubrics • {dbStats.remedies.toLocaleString()} Remedies • {dbStats.chapters} Chapters
            </span>
          </div>

          <button
            onClick={() => window.print()}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <Printer className="w-4 h-4" />
            <span>Print Analysis</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Left = Tree / Search Explorer, Right = Radar Multi-Clipboard Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 4 Cols: Book Tree / Search Explorer */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3 flex flex-col h-[820px]">
          {/* Explorer Header & Mode Toggle */}
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                Repertory Explorer
              </span>
            </div>

            {/* Tree vs Search Toggle Button */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                onClick={() => setExplorerMode('TREE')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                  explorerMode === 'TREE'
                    ? 'bg-indigo-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FolderTree className="w-3.5 h-3.5" />
                <span>Tree Book</span>
              </button>
              <button
                onClick={() => setExplorerMode('SEARCH')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                  explorerMode === 'SEARCH'
                    ? 'bg-indigo-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Fast Search</span>
              </button>
            </div>
          </div>

          {/* Chapter Selector Dropdown */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-thin">
            {chapters.slice(0, 14).map(ch => (
              <button
                key={ch.name}
                onClick={() => setSelectedChapter(ch.name)}
                className={`text-[10px] px-2.5 py-1 rounded-md font-bold whitespace-nowrap transition-all cursor-pointer ${
                  selectedChapter === ch.name
                    ? 'bg-indigo-800 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {ch.name} ({ch.rubric_count})
              </button>
            ))}
          </div>

          {/* MODE A: HIERARCHICAL TREE BOOK VIEW */}
          {explorerMode === 'TREE' && (
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              <div className="text-[11px] text-slate-500 font-medium px-1 flex items-center justify-between">
                <span>Chapter: <strong className="text-indigo-900 font-bold">{selectedChapter}</strong></span>
                <span>{treeTopics.length} Main Topics</span>
              </div>

              {loadingTree && treeTopics.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-400 animate-pulse">
                  Loading {selectedChapter} tree hierarchy...
                </div>
              )}

              {treeTopics.map(item => {
                const isExpanded = expandedTopic === item.topic;
                return (
                  <div key={item.topic} className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/50">
                    {/* Topic Header Node */}
                    <div
                      onClick={() => handleSelectTopic(item.topic)}
                      className={`p-2.5 flex items-center justify-between cursor-pointer transition-colors ${
                        isExpanded ? 'bg-indigo-50 border-b border-indigo-200' : 'hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-indigo-700 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <span className="text-xs font-bold text-slate-900 uppercase truncate">
                          {item.topic}
                        </span>
                      </div>
                      <span className="text-[10px] bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full font-bold">
                        {item.sub_count} rubrics
                      </span>
                    </div>

                    {/* Sub-Rubrics Branch */}
                    {isExpanded && (
                      <div className="p-2 space-y-1.5 bg-white divide-y divide-slate-100 max-h-72 overflow-y-auto">
                        {treeSubrubrics.length === 0 && (
                          <div className="p-4 text-center text-[11px] text-slate-400">
                            Loading sub-rubrics...
                          </div>
                        )}
                        {treeSubrubrics.map(sub => {
                          const isAdded = !!selectedRubricMeta[sub.id];
                          return (
                            <div key={sub.id} className="pt-1.5 flex items-center justify-between gap-2">
                              <div className="flex-1 min-w-0">
                                <div className="text-xs font-medium text-slate-800 truncate" title={sub.full_path}>
                                  {sub.rubric_name}
                                </div>
                                <span className="text-[10px] text-slate-400">
                                  {sub.remedy_count} remedies listed
                                </span>
                              </div>

                              {!isAdded ? (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    onClick={() => handleAddRubricToClipboard(sub.id, 1)}
                                    className="px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded text-[10px] font-bold cursor-pointer"
                                    title="Add to Clipboard 1 (Mentals)"
                                  >
                                    +CB1
                                  </button>
                                  <button
                                    onClick={() => handleAddRubricToClipboard(sub.id, 2)}
                                    className="px-1.5 py-0.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded text-[10px] font-bold cursor-pointer"
                                    title="Add to Clipboard 2 (Generals)"
                                  >
                                    +CB2
                                  </button>
                                  <button
                                    onClick={() => handleAddRubricToClipboard(sub.id, 3)}
                                    className="px-1.5 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded text-[10px] font-bold cursor-pointer"
                                    title="Add to Clipboard 3 (Particulars)"
                                  >
                                    +CB3
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[10px] text-indigo-700 font-bold px-2 py-0.5 bg-indigo-100 rounded-md shrink-0">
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
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search 146,201 rubrics (e.g. distension evening, anxiety, fear)..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 bg-slate-50 text-xs rounded-lg border border-slate-300 focus:bg-white focus:ring-2 focus:ring-indigo-500 font-medium"
                />
                {isSearching && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-indigo-600 animate-pulse">
                    searching...
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                {availableRubrics.length === 0 && !isSearching && (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No rubrics found. Try typing another symptom keyword.
                  </div>
                )}

                {availableRubrics.map(rubric => {
                  const isAdded = !!selectedRubricMeta[rubric.id];
                  return (
                    <div
                      key={rubric.id}
                      className={`p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                        isAdded ? 'bg-indigo-50/70 border-indigo-200' : 'bg-slate-50/50 border-slate-200 hover:bg-slate-100/60'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <span className="text-[9px] font-bold text-indigo-700 uppercase block">
                          {rubric.chapter}
                        </span>
                        <div className="text-xs font-semibold text-slate-900 truncate" title={rubric.full_path}>
                          {rubric.rubric_name}
                        </div>
                        <span className="text-[10px] text-slate-400">
                          {rubric.remedy_count} remedies listed
                        </span>
                      </div>

                      {!isAdded ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => handleAddRubricToClipboard(rubric.id, 1)}
                            className="px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded text-[10px] font-bold cursor-pointer"
                            title="Add to Clipboard 1 (Mentals)"
                          >
                            +CB1
                          </button>
                          <button
                            onClick={() => handleAddRubricToClipboard(rubric.id, 2)}
                            className="px-1.5 py-0.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded text-[10px] font-bold cursor-pointer"
                            title="Add to Clipboard 2 (Generals)"
                          >
                            +CB2
                          </button>
                          <button
                            onClick={() => handleAddRubricToClipboard(rubric.id, 3)}
                            className="px-1.5 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded text-[10px] font-bold cursor-pointer"
                            title="Add to Clipboard 3 (Particulars)"
                          >
                            +CB3
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-indigo-700 font-bold px-2 py-0.5 bg-indigo-100 rounded-md shrink-0">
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
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4 flex flex-col h-[820px]">
          {/* Radar Multi-Clipboard Tabs */}
          <div className="flex flex-wrap items-center justify-between border-b border-slate-200 pb-3 gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Tab 0: Master Combined Totality */}
              <button
                onClick={() => setActiveClipboardTab(0)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeClipboardTab === 0
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <span>Master Totality</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  activeClipboardTab === 0 ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-700'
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
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all ${
                      isActive
                        ? 'bg-indigo-700 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <span>CB{cb.id}: {cb.name}</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      isActive ? 'bg-indigo-900 text-white' : 'bg-slate-200 text-slate-700'
                    }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              {eliminativeRubricIds.length > 0 && (
                <span className="text-xs font-extrabold bg-rose-100 text-rose-800 px-2.5 py-1 rounded-lg border border-rose-200">
                  {eliminativeRubricIds.length} Eliminative Filter Active
                </span>
              )}
              {sortedRemedies.length > 0 && (
                <span className="text-xs font-bold bg-emerald-100 text-emerald-800 px-3 py-1 rounded-lg border border-emerald-200">
                  {sortedRemedies.filter(r => !r.eliminated).length} Valid Remedies
                </span>
              )}
            </div>
          </div>

          {/* Active Rubrics Chips (with Weight and Eliminative Toggles) */}
          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-wrap items-center gap-2 min-h-[48px]">
            <span className="text-[10px] font-extrabold uppercase text-slate-400 mr-1">
              Active Clipboard Rubrics:
            </span>
            {displayRubrics.length === 0 ? (
              <span className="text-xs text-slate-400 italic">
                No rubrics in this clipboard tab. Add rubrics from the left explorer.
              </span>
            ) : (
              displayRubrics.map((r, idx) => {
                const meta = selectedRubricMeta[r.id] || { clipboardId: 1, weight: 1, isEliminative: false };
                return (
                  <div
                    key={r.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold shadow-2xs border ${
                      meta.isEliminative
                        ? 'bg-rose-50 border-rose-300 text-rose-950 underline decoration-rose-600 decoration-2'
                        : 'bg-white border-slate-200 text-slate-900'
                    }`}
                  >
                    <span className="text-indigo-600 font-extrabold">{idx + 1}.</span>
                    <span className="truncate max-w-[160px]" title={r.full_path}>
                      {r.chapter}: {r.rubric_name}
                    </span>

                    {/* Weight Selector */}
                    <button
                      onClick={() => handleChangeWeight(r.id, meta.weight === 3 ? 1 : meta.weight + 1)}
                      className="px-1 bg-slate-100 hover:bg-slate-200 text-[10px] font-black rounded text-indigo-700 cursor-pointer"
                      title="Toggle Rubric Weight (1x, 2x, 3x)"
                    >
                      {meta.weight}x
                    </button>

                    {/* Eliminative Toggle (Underline in Radar) */}
                    <button
                      onClick={() => handleToggleEliminative(r.id)}
                      className={`p-0.5 rounded cursor-pointer ${
                        meta.isEliminative ? 'text-rose-600 font-black' : 'text-slate-400 hover:text-slate-600'
                      }`}
                      title={meta.isEliminative ? 'Eliminative: remedies without this are excluded' : 'Click to make Eliminative (Underline)'}
                    >
                      {meta.isEliminative ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                    </button>

                    {/* Remove Rubric */}
                    <button
                      onClick={() => handleRemoveRubric(r.id)}
                      className="text-slate-400 hover:text-rose-600 ml-0.5 cursor-pointer"
                      title="Remove rubric"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Scoring Grid Table */}
          <div className="flex-1 overflow-x-auto overflow-y-auto border border-slate-200 rounded-xl bg-white">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-900 text-white sticky top-0 z-10 text-[11px] font-bold">
                <tr>
                  <th className="p-2.5 border-r border-slate-800 w-10 text-center">#</th>
                  <th className="p-2.5 border-r border-slate-800 min-w-[140px]">Remedy</th>
                  <th className="p-2.5 border-r border-slate-800 text-center bg-indigo-950/90 text-indigo-200 w-24">
                    Symptoms ({displayRubrics.length})
                  </th>
                  <th className="p-2.5 border-r border-slate-800 text-center bg-purple-950/90 text-purple-200 w-20">
                    Sum Points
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
                        <span className="block text-[9px] text-slate-400">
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
              <tbody className="divide-y divide-slate-200 font-medium text-slate-800">
                {sortedRemedies.slice(0, 60).map((scored, index) => {
                  const isTopMatch = index === 0 && !scored.eliminated;
                  return (
                    <tr
                      key={scored.abbrev}
                      className={`hover:bg-indigo-50/40 transition-colors ${
                        scored.eliminated ? 'opacity-30 bg-slate-100 line-through' : (isTopMatch ? 'bg-amber-50/50 font-semibold' : '')
                      }`}
                    >
                      {/* Rank */}
                      <td className="p-2.5 border-r border-slate-200 text-center">
                        {isTopMatch ? (
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold shadow-xs">
                            1
                          </span>
                        ) : (
                          <span className="text-slate-400 text-xs">{index + 1}</span>
                        )}
                      </td>

                      {/* Remedy Name & Abbr */}
                      <td className="p-2.5 border-r border-slate-200">
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="font-extrabold text-slate-900 block text-xs">
                              {scored.name}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono">
                              {scored.abbrev}
                            </span>
                          </div>
                          {isTopMatch && (
                            <span className="text-[9px] bg-amber-200 text-amber-900 font-bold px-1.5 py-0.5 rounded-sm">
                              Simillimum
                            </span>
                          )}
                          {scored.eliminated && (
                            <span className="text-[9px] bg-rose-200 text-rose-900 font-bold px-1.5 py-0.5 rounded-sm">
                              Eliminated
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Symptoms Covered */}
                      <td className="p-2.5 border-r border-slate-200 text-center font-extrabold text-indigo-700 bg-indigo-50/30">
                        {scored.symptomsCovered}/{displayRubrics.length}
                      </td>

                      {/* Total Points */}
                      <td className="p-2.5 border-r border-slate-200 text-center font-black text-purple-700 bg-purple-50/30 text-sm">
                        {scored.totalPoints}
                      </td>

                      {/* Grade in Each Rubric */}
                      {displayRubrics.map(rubric => {
                        const grade = scored.grades[rubric.id] || 0;
                        return (
                          <td
                            key={rubric.id}
                            className="p-2 border-r border-slate-200 text-center"
                          >
                            {grade === 4 && (
                              <span className="inline-block px-1.5 py-0.5 rounded-md bg-purple-600 text-white font-black text-xs shadow-2xs">
                                4
                              </span>
                            )}
                            {grade === 3 && (
                              <span className="inline-block px-1.5 py-0.5 rounded-md bg-rose-600 text-white font-black text-xs shadow-2xs">
                                3
                              </span>
                            )}
                            {grade === 2 && (
                              <span className="inline-block px-1.5 py-0.5 rounded-md bg-blue-600 text-white font-bold text-xs shadow-2xs">
                                2
                              </span>
                            )}
                            {grade === 1 && (
                              <span className="inline-block px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium text-xs">
                                1
                              </span>
                            )}
                            {grade === 0 && (
                              <span className="text-slate-300 text-[10px]">-</span>
                            )}
                          </td>
                        );
                      })}

                      {/* Actions: View Monograph & Prescribe */}
                      <td className="p-2 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => handleOpenMonograph(scored)}
                            className="p-1 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-[11px] font-bold cursor-pointer transition-colors"
                            title="Open Boericke Materia Medica"
                          >
                            Materia Medica
                          </button>
                          <button
                            onClick={() => handlePrescribeRemedy(scored)}
                            disabled={scored.eliminated}
                            className="p-1 px-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white rounded-md text-[11px] font-bold cursor-pointer transition-colors"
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
            <div className="bg-gradient-to-r from-teal-50 to-indigo-50 rounded-xl p-3 border border-teal-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center font-black">
                  <Award className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    Highest Ranking Simillimum: <strong className="text-teal-900">{sortedRemedies[0].name}</strong>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Covers <strong>{sortedRemedies[0].symptomsCovered}/{displayRubrics.length}</strong> patient symptoms with a total score of <strong>{sortedRemedies[0].totalPoints}</strong> points.
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleOpenMonograph(sortedRemedies[0])}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-teal-300 text-teal-900 rounded-lg text-xs font-bold cursor-pointer"
                >
                  View Boericke Monograph
                </button>
                <button
                  onClick={() => handlePrescribeRemedy(sortedRemedies[0])}
                  className="px-4 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <span>1-Click Prescribe</span>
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
          <div className="bg-white w-full max-w-xl h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="bg-slate-900 text-white p-5 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-teal-400 uppercase tracking-widest flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5" />
                  Boericke Classical Materia Medica
                </div>
                <h3 className="text-lg font-black">{inspectRemedy.heading || inspectRemedy.name}</h3>
                <div className="text-xs text-slate-400">
                  Abbreviation: <span className="text-teal-200 font-semibold">{inspectRemedy.abbrev}</span>
                </div>
              </div>
              <button
                onClick={() => setInspectRemedy(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Monograph Body */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              {inspectRemedy.sections && inspectRemedy.sections.length > 0 ? (
                inspectRemedy.sections.map((sec, idx) => (
                  <div key={idx} className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1.5">
                    <span className="font-extrabold uppercase text-indigo-950 block text-[11px] border-b border-slate-200 pb-1">
                      {sec.heading}
                    </span>
                    <div className="text-slate-700 leading-relaxed whitespace-pre-line">
                      {sec.content}
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-4 bg-slate-50 rounded-xl text-slate-600">
                  No additional monograph sections available for this remedy.
                </div>
              )}
            </div>

            {/* Drawer Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                onClick={() => setInspectRemedy(null)}
                className="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-700 cursor-pointer"
              >
                Close
              </button>
              <button
                onClick={() => {
                  handlePrescribeRemedy(inspectRemedy);
                  setInspectRemedy(null);
                }}
                className="px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl font-bold cursor-pointer flex items-center gap-1.5"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40">
          <div className="bg-white p-4 rounded-xl shadow-xl flex items-center gap-3 text-xs font-bold text-slate-800">
            <div className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
            <span>Fetching Boericke Materia Medica...</span>
          </div>
        </div>
      )}
    </div>
  );
};
