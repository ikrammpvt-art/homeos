import { apiFetch } from './apiClient';
// Service to interface with the SQLite Repertory Database
import { CLASSICAL_RUBRICS, CLASSICAL_REMEDIES, REPERTORY_CHAPTERS } from '../data/repertoryDatabase';

export interface ChapterItem {
  name: string;
  rubric_count: number;
}

export interface RubricSearchResult {
  id: number | string;
  chapter: string;
  rubric_name: string;
  full_path: string;
  remedy_count: number;
  source?: string;
}

export interface RubricFullDetail {
  id: number | string;
  chapter: string;
  rubric_name: string;
  full_path: string;
  remedy_count: number;
  source?: string;
  remedies: Record<string, {
    remedyId?: number;
    remedyName: string;
    grade: number;
  }>;
}

export interface TreeTopic {
  topic: string;
  sub_count: number;
  total_remedies: number;
  sample_id: number;
}

export interface ClipboardItem {
  id: number;
  name: string;
  icon: string;
  color: string;
  description: string;
}

export interface MateriaMedicaMonograph {
  id?: number;
  abbrev: string;
  name: string;
  heading?: string;
  sections?: Array<{
    heading: string;
    content: string;
  }>;
}

export const RADAR_CLIPBOARDS: ClipboardItem[] = [
  { id: 1, name: 'Mentals', icon: 'Brain', color: 'indigo', description: 'Mental rubrics, emotions & disposition' },
  { id: 2, name: 'Generals', icon: 'Thermometer', color: 'purple', description: 'Physical generals, thermals, cravings' },
  { id: 3, name: 'Particulars', icon: 'Activity', color: 'emerald', description: 'Chief complaints & organ symptoms' },
  { id: 4, name: 'Causation', icon: 'Zap', color: 'amber', description: 'Triggering factors & eliminative rubrics' },
];

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'X-User-Role': 'doctor',
  };
  try {
    const token = localStorage.getItem('homoeo_jwt_token');
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const saved = localStorage.getItem('homoeo_auth_user');
    if (saved) {
      const user = JSON.parse(saved);
      headers['X-User-Role'] = user.role || 'doctor';
      headers['X-User-Id'] = user.id || '';
    }
  } catch {}
  return headers;
}

export async function fetchDatabaseStats() {
  try {
    const res = await apiFetch('/api/stats', { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('API failed');
    const data = await res.json();
    return data.stats;
  } catch (err) {
    return {
      rubrics: 146201,
      remedies: 2432,
      chapters: 103,
      links: 1379592,
      materiaMedica: 686,
    };
  }
}

export async function fetchAllChapters(): Promise<ChapterItem[]> {
  try {
    const res = await apiFetch('/api/chapters', { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('API failed');
    const data = await res.json();
    return data.chapters || [];
  } catch (err) {
    return REPERTORY_CHAPTERS.map(ch => ({ name: ch, rubric_count: 5 }));
  }
}

export async function fetchChapterTreeTopics(chapter: string): Promise<TreeTopic[]> {
  try {
    const res = await apiFetch(`/api/tree-topics?chapter=${encodeURIComponent(chapter)}&limit=80`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('API failed');
    const data = await res.json();
    return data.topics || [];
  } catch (err) {
    return [];
  }
}

export async function fetchTreeSubrubrics(chapter: string, topic: string): Promise<RubricSearchResult[]> {
  try {
    const res = await apiFetch(`/api/tree-subrubrics?chapter=${encodeURIComponent(chapter)}&topic=${encodeURIComponent(topic)}&limit=150`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('API failed');
    const data = await res.json();
    return data.subrubrics || [];
  } catch (err) {
    return [];
  }
}

export async function searchDatabaseRubrics(
  query: string,
  chapter: string = 'ALL',
  limit: number = 50
): Promise<RubricSearchResult[]> {
  try {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (chapter && chapter !== 'ALL') params.set('chapter', chapter);
    params.set('limit', String(limit));

    const res = await apiFetch(`/api/rubrics?${params.toString()}`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('API failed');
    const data = await res.json();
    return data.rubrics || [];
  } catch (err) {
    return CLASSICAL_RUBRICS
      .filter(r => {
        const matchCh = chapter === 'ALL' || r.chapter === chapter;
        const matchQ = !query || r.fullPath.toLowerCase().includes(query.toLowerCase());
        return matchCh && matchQ;
      })
      .map(r => ({
        id: r.id,
        chapter: r.chapter,
        rubric_name: r.rubricName,
        full_path: r.fullPath,
        remedy_count: Object.keys(r.remedies).length,
      }));
  }
}

export async function fetchRubricsDetails(ids: Array<number | string>): Promise<RubricFullDetail[]> {
  if (ids.length === 0) return [];

  const numericIds = ids.filter(id => typeof id === 'number' || /^\d+$/.test(String(id)));
  const stringIds = ids.filter(id => typeof id === 'string' && !/^\d+$/.test(id));

  let apiRubrics: RubricFullDetail[] = [];

  if (numericIds.length > 0) {
    try {
      const res = await apiFetch(`/api/rubric-details?ids=${numericIds.join(',')}`, { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        apiRubrics = data.rubrics || [];
      }
    } catch (e) {
      console.warn('Failed to fetch from /api/rubric-details', e);
    }
  }

  const localRubrics: RubricFullDetail[] = CLASSICAL_RUBRICS
    .filter(r => stringIds.includes(r.id))
    .map(r => ({
      id: r.id,
      chapter: r.chapter,
      rubric_name: r.rubricName,
      full_path: r.fullPath,
      remedy_count: Object.keys(r.remedies).length,
      remedies: Object.entries(r.remedies).reduce((acc, [abbr, grade]) => {
        const remObj = CLASSICAL_REMEDIES[abbr];
        acc[abbr] = {
          remedyName: remObj ? remObj.name : abbr,
          grade: grade,
        };
        return acc;
      }, {} as RubricFullDetail['remedies']),
    }));

  return [...apiRubrics, ...localRubrics];
}

export async function fetchRemedyMateriaMedica(param: string | number): Promise<MateriaMedicaMonograph | null> {
  try {
    const res = await apiFetch(`/api/materia-medica/${encodeURIComponent(param)}`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('API failed');
    const data = await res.json();
    if (data.success && data.remedy) {
      return {
        id: data.remedy.id,
        abbrev: data.remedy.abbrev,
        name: data.remedy.name,
        heading: data.materiaMedica?.heading,
        sections: data.materiaMedica?.sections || [],
      };
    }
  } catch (err) {
    console.warn('API Materia Medica fetch fallback', err);
  }

  const local = CLASSICAL_REMEDIES[String(param).toLowerCase()];
  if (local) {
    return {
      abbrev: local.abbreviation,
      name: local.name,
      heading: `${local.name.toUpperCase()} (${local.germanName})`,
      sections: [
        { heading: 'Keynotes', content: local.keynotes.join('\n• ') },
        { heading: 'Mind & Disposition', content: local.mind },
        { heading: 'Modalities Aggravation (<)', content: local.modalitiesAgg.join(', ') },
        { heading: 'Modalities Amelioration (>)', content: local.modalitiesAmel.join(', ') },
        { heading: 'Complementary Remedies', content: local.complementary.join(', ') },
      ],
    };
  }

  return null;
}

export interface RemedySuggestion {
  id: number;
  abbrev: string;
  name: string;
}

export async function searchRemedies(query: string): Promise<RemedySuggestion[]> {
  if (!query.trim()) return [];
  try {
    const res = await apiFetch(`/api/remedies/search?q=${encodeURIComponent(query)}`, { headers: getAuthHeaders() });
    if (!res.ok) return [];
    const data = await res.json();
    return data.remedies || [];
  } catch {
    return [];
  }
}

export interface NewRubricPayload {
  chapter: string;
  rubricName: string;
  source?: string;
  remedies: Array<{
    abbrev: string;
    name?: string;
    grade: number;
  }>;
}

export async function addCustomRubric(payload: NewRubricPayload): Promise<{ success: boolean; rubric?: any; message: string }> {
  const res = await apiFetch('/api/rubrics/add', {
    method: 'POST',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'Failed to add rubric to database');
  }
  return data;
}

export async function bulkImportRubrics(items: NewRubricPayload[]): Promise<{ success: boolean; addedCount: number; message: string }> {
  const res = await apiFetch('/api/rubrics/bulk-import', {
    method: 'POST',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ items }),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.message || 'Bulk import failed');
  }
  return data;
}
